import * as anchor from "@coral-xyz/anchor";
import { assert } from "chai";
import BN from "bn.js";
import { Program } from "@coral-xyz/anchor";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { SavingsNew } from "../target/types/savings_new";

describe("savings_new", () => {
  // Run tests against Surfpool RPC (set ANCHOR_PROVIDER_URL accordingly when running tests).
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.savingsNew as Program<SavingsNew>;
  const tenYearsInSeconds = 10 * 365 * 24 * 60 * 60;

  const deriveVaultState = (user: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("state"), user.toBuffer()], program.programId)[0];

  const deriveVault = (user: PublicKey) =>
    PublicKey.findProgramAddressSync([Buffer.from("vault"), user.toBuffer()], program.programId)[0];

  const surfnetRpc = async (method: string, params: unknown[]) => {
    const response = await fetch(provider.connection.rpcEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method,
        params,
      }),
    });

    const body: any = await response.json();
    if (body.error) {
      throw new Error(`${method} failed: ${JSON.stringify(body.error)}`);
    }
    return body.result;
  };

  const getCurrentUnixTime = async (): Promise<number> => {
    const slot = await provider.connection.getSlot("confirmed");
    const blockTime = await provider.connection.getBlockTime(slot);
    if (blockTime === null) {
      throw new Error("Unable to fetch current block time");
    }
    return blockTime;
  };

  const timeTravelForward = async () => {
    const epochInfo = await provider.connection.getEpochInfo("confirmed");
    await surfnetRpc("surfnet_timeTravel", [
      {
        absoluteEpoch: epochInfo.epoch + 2,
      },
    ]);
  };

  const createAndFundUser = async () => {
    const user = Keypair.generate();
    const sig = await provider.connection.requestAirdrop(user.publicKey, 2 * LAMPORTS_PER_SOL);
    await provider.connection.confirmTransaction(sig, "confirmed");
    return user;
  };

  const initializeForUser = async (user: Keypair, withdrawTime: BN) => {
    const vaultState = deriveVaultState(user.publicKey);
    const vault = deriveVault(user.publicKey);

    await program.methods
      .initialize(withdrawTime)
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    return { vaultState, vault };
  };

  const expectAnchorErrorCode = (error: unknown, expectedCode: string) => {
    const maybeAnchorError = error as { error?: { errorCode?: { code?: string } }; message?: string };
    const actualCode = maybeAnchorError?.error?.errorCode?.code;
    assert(
      actualCode === expectedCode || maybeAnchorError?.message?.includes(expectedCode),
      `Expected error code ${expectedCode}, got ${JSON.stringify(error)}`,
    );
  };

  it("rejects initialize when withdraw_time is in the past", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();

    try {
      await initializeForUser(user, new BN(now - 10));
      assert.fail("initialize should fail for past timestamp");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdrawTime");
    }
  });

  it("rejects initialize when withdraw_time exceeds max lock window", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();
    const beyondMax = now + tenYearsInSeconds + 1;

    try {
      await initializeForUser(user, new BN(beyondMax));
      assert.fail("initialize should fail for timestamp beyond 10 years");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdrawTime");
    }
  });

  it("initializes vault state and funds vault rent-exempt balance", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();
    const withdrawTime = now + 3600;
    const { vaultState, vault } = await initializeForUser(user, new BN(withdrawTime));

    const state = await program.account.vaultState.fetch(vaultState);
    assert.strictEqual(state.withdrawTime.toNumber(), withdrawTime);
    assert.isAtLeast(state.vaultBump, 0);
    assert.isAtLeast(state.vaultstateBump, 0);

    const vaultInfo = await provider.connection.getAccountInfo(vault);
    assert.isNotNull(vaultInfo, "vault account should exist");
    const rentExempt = await provider.connection.getMinimumBalanceForRentExemption(0);
    assert.strictEqual(vaultInfo!.lamports, rentExempt);
  });

  it("prevents withdrawing before unlock time", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();
    const { vaultState, vault } = await initializeForUser(user, new BN(now + 3600));

    await program.methods
      .deposit(new BN(1_000_000))
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    try {
      await program.methods
        .withdraw(new BN(1))
        .accounts({
          user: user.publicKey,
        })
        .signers([user])
        .rpc();
      assert.fail("withdraw should fail before unlock time");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdraw");
    }
  });

  it("enforces withdraw amount limit after unlock and allows valid withdrawal", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();
    const { vaultState, vault } = await initializeForUser(user, new BN(now + 600));
    const depositAmount = 5_000_000;

    await program.methods
      .deposit(new BN(depositAmount))
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    await timeTravelForward();

    const rentExempt = await provider.connection.getMinimumBalanceForRentExemption(0);
    const vaultBalanceBefore = await provider.connection.getBalance(vault);
    const amountThatLeavesLessThanRent = vaultBalanceBefore - rentExempt + 1;
    const amountThatLeavesExactlyRent = vaultBalanceBefore - rentExempt;
    const maxAllowedByProgram = vaultBalanceBefore - rentExempt - 1;
    assert.isAbove(maxAllowedByProgram, 0);

    try {
      await program.methods
        .withdraw(new BN(amountThatLeavesLessThanRent))
        .accounts({
          user: user.publicKey,
        })
        .signers([user])
        .rpc();
      assert.fail("withdraw should fail when remaining lamports would go below rent exempt");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdrawAmount");
    }

    try {
      await program.methods
        .withdraw(new BN(amountThatLeavesExactlyRent))
        .accounts({
          user: user.publicKey,
        })
        .signers([user])
        .rpc();
      assert.fail("withdraw should fail when remaining lamports would be exactly rent exempt");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdrawAmount");
    }

    await program.methods
      .withdraw(new BN(maxAllowedByProgram))
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    const vaultBalanceAfter = await provider.connection.getBalance(vault);
    assert.strictEqual(vaultBalanceAfter, rentExempt + 1);
  });

  it("blocks close before unlock and closes state/vault after unlock", async () => {
    const user = await createAndFundUser();
    const now = await getCurrentUnixTime();
    const { vaultState, vault } = await initializeForUser(user, new BN(now + 600));

    await program.methods
      .deposit(new BN(2_000_000))
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    try {
      await program.methods
        .close()
        .accounts({
          user: user.publicKey,
        })
        .signers([user])
        .rpc();
      assert.fail("close should fail before unlock time");
    } catch (error) {
      expectAnchorErrorCode(error, "InvalidWithdraw");
    }

    await timeTravelForward();

    await program.methods
      .close()
      .accounts({
        user: user.publicKey,
      })
      .signers([user])
      .rpc();

    const stateInfo = await provider.connection.getAccountInfo(vaultState);
    const vaultInfo = await provider.connection.getAccountInfo(vault);
    assert.isNull(stateInfo, "vault_state should be closed");
    assert.isNull(vaultInfo, "vault should be closed once lamports are drained");
  });
});
