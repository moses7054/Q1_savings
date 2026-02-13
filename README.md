# savings_new

A simple Solana savings vault program built with Anchor.

## What it does

- `initialize(withdraw_time)` creates:
  - `vault_state` (program state account)
  - `vault` (system account PDA used to hold lamports)
- `deposit(amount)` moves lamports from user to `vault`
- `withdraw(amount)` allows withdrawal only after `withdraw_time`
- `close()` drains vault lamports and closes `vault_state`

## Rules in this program

- `withdraw_time` must be in the future
- max lock window is 10 years
- withdraw is blocked before unlock time
- withdraw amount must keep the vault above rent-exempt threshold

## Local setup

Build program:

```bash
anchor build
```

## Run tests

Start Surfnet:

```bash
surfpool start
```

In another terminal:

```bash
anchor test --skip-local-validator --skip-deploy
```

## Project structure

- `programs/savings_new/src/` - on-chain program
- `tests/savings_new.ts` - integration tests
- `runbooks/` - Surfpool runbooks
