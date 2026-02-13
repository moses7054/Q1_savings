use anchor_lang::prelude::*;

#[derive(InitSpace)]
#[account]
pub struct VaultState {
    pub withdraw_time: i64,
    pub vaultstate_bump: u8,
    pub vault_bump: u8,
}
