use crate::{constants::TEN_YEARS_IN_SECONDS, error::ErrorCode, state::VaultState};
use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(init, payer = user, seeds = [b"state", user.key().as_ref()], bump, space = VaultState::DISCRIMINATOR.len() + VaultState::INIT_SPACE)]
    pub vault_state: Account<'info, VaultState>,

    #[account(mut, seeds = [b"vault", user.key().as_ref()], bump)]
    pub vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

impl<'info> Initialize<'info> {
    pub fn init(&mut self, bumps: &InitializeBumps, withdraw_time: i64) -> Result<()> {
        // In initialization we will get the time in unix timestamp and store it in the vault state.
        // we will check if the time is in future and if so it is not exceeding 10 years.
        // we will initialize the vault by making it rent exempt.

        let current_time = Clock::get()?.unix_timestamp;

        let max_withdraw_time = current_time + TEN_YEARS_IN_SECONDS;

        require!(
            withdraw_time > current_time && withdraw_time < max_withdraw_time,
            ErrorCode::InvalidWithdrawTime
        );

        // Get the amount of lamports needed to make the vault rent exempt
        let rent_exempt = Rent::get()?.minimum_balance(self.vault.to_account_info().data_len());

        // Transfer the rent-exempt amount from the user to the vault
        let cpi_program = self.system_program.to_account_info();
        let cpi_accounts = Transfer {
            from: self.user.to_account_info(),
            to: self.vault.to_account_info(),
        };

        let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts);

        transfer(cpi_ctx, rent_exempt)?;

        self.vault_state.set_inner(VaultState {
            withdraw_time,
            vaultstate_bump: bumps.vault_state,
            vault_bump: bumps.vault,
        });

        Ok(())
    }
}
