use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};

use crate::{error::ErrorCode, VaultState};

#[derive(Accounts)]
pub struct Close<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        close = user,
        seeds = [b"state", user.key().as_ref()],
        bump = vault_state.vaultstate_bump
    )]
    pub vault_state: Account<'info, VaultState>,

    #[account(mut, seeds = [b"vault", user.key().as_ref()], bump = vault_state.vault_bump)]
    pub vault: SystemAccount<'info>,

    pub system_program: Program<'info, System>,
}

impl<'info> Close<'info> {
    pub fn close(&mut self) -> Result<()> {
        // check if withdraw restricion time is up
        require!(
            Clock::get()?.unix_timestamp > self.vault_state.withdraw_time,
            ErrorCode::InvalidWithdraw
        );

        let cpi_program = self.system_program.to_account_info();
        let cpi_accounts = Transfer {
            from: self.vault.to_account_info(),
            to: self.user.to_account_info(),
        };
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"vault",
            self.user.key.as_ref(),
            &[self.vault_state.vault_bump],
        ]];
        let cpi_context = CpiContext::new_with_signer(cpi_program, cpi_accounts, signer_seeds);
        transfer(cpi_context, self.vault.lamports())?;

        Ok(())
    }
}
