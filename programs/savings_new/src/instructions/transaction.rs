use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};

use crate::{error::ErrorCode, VaultState};

#[derive(Accounts)]
pub struct Transaction<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(seeds = [b"state", user.key().as_ref()], bump = vault_state.vaultstate_bump)]
    pub vault_state: Account<'info, VaultState>,

    #[account(mut, seeds = [b"vault", user.key().as_ref()], bump = vault_state.vault_bump)]
    pub vault: SystemAccount<'info>,
    pub system_program: Program<'info, System>,
}

impl<'info> Transaction<'info> {
    pub fn deposit(&mut self, amount: u64) -> Result<()> {
        let cpi_program = self.system_program.to_account_info();

        let cpi_accounts = Transfer {
            from: self.user.to_account_info(),
            to: self.vault.to_account_info(),
        };

        let cpi_ctx = CpiContext::new(cpi_program, cpi_accounts);

        transfer(cpi_ctx, amount)?;
        Ok(())
    }

    pub fn withdraw(&mut self, amount: u64) -> Result<()> {
        // check if withdraw restricion time is up
        require!(
            Clock::get()?.unix_timestamp > self.vault_state.withdraw_time,
            ErrorCode::InvalidWithdraw
        );

        // check if withdraw amount < vault_amount and rent exempt is still left in the vault.
        let rent_exempt = Rent::get()?.minimum_balance(self.vault.to_account_info().data_len());
        require!(
            amount < self.vault.lamports() && self.vault.lamports() - amount > rent_exempt,
            ErrorCode::InvalidWithdrawAmount
        );

        let cpi_program = self.system_program.to_account_info();

        let cpi_accounts = Transfer {
            from: self.vault.to_account_info(),
            to: self.user.to_account_info(),
        };

        // Seeds must be defined with type &[&[&[_]]] so the compiler understands this type must be inferred
        // With this we can avoid creating a extra variable for not having the right lifetime
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"vault",
            // The AccountInfo struct lives long enough, as long as the transaction,
            // so we can avoid creating an extra variabe by using it
            self.user.key.as_ref(),
            &[self.vault_state.vault_bump],
        ]];

        let cpi_ctx = CpiContext::new_with_signer(cpi_program, cpi_accounts, signer_seeds);

        transfer(cpi_ctx, amount)?;

        Ok(())
    }
}
