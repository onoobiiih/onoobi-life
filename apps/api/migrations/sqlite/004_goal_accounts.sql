-- Meus Sonhos: o valor guardado sai de uma conta (e volta para ela ao retirar).
ALTER TABLE goal_contributions ADD COLUMN account_id TEXT REFERENCES financial_accounts (id) ON DELETE SET NULL;
CREATE INDEX idx_goal_contrib_account ON goal_contributions (account_id);

-- Valores guardados antes desta versão passam a sair da conta mais antiga da mesma moeda (exceto cartão).
UPDATE goal_contributions SET account_id = (
  SELECT a.id FROM financial_accounts a JOIN goals g ON g.id = goal_contributions.goal_id
  WHERE a.user_id = goal_contributions.user_id AND a.currency = g.currency AND a.type <> 'credit_card' AND a.archived = FALSE
  ORDER BY a.created_at ASC LIMIT 1
) WHERE account_id IS NULL;
