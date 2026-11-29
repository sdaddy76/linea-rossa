-- Posti guidati dall'IA (2026-11-30): il server registra il livello in game_players.bot_difficulty.
alter table public.game_players drop constraint game_players_bot_difficulty_check;
alter table public.game_players add constraint game_players_bot_difficulty_check
  check (bot_difficulty = any (array['easy','normal','hard','ia-facile','ia-medio','ia-difficile']));
