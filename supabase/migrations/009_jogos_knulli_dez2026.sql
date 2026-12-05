-- 009 · Números de jogos após limpeza Knulli (dez 2026)
-- Anbernic: Stock Modded 5404/8716, Knulli 5006/8149 -> mostra o mínimo comum (5000 / 8100)
-- TrimUI Smart PRO: CrossMix 4955/7549 (ou Knulli 5006/8149) -> 4900 / 7500
-- TrimUI Brick: Knulli 5006/8149 (NextUI a sair) -> 5000 / 8100
update models set games_64 = '5000', games_128 = '8100'
  where brand = 'Anbernic' and os_frontend = 'Stock Modded OS ou Knulli';
update models set os_frontend = 'CrossMix OS ou Knulli', games_64 = '4900', games_128 = '7500'
  where name = 'TrimUI Smart PRO';
update models set os_frontend = 'Knulli (ou NextUI OS)', games_64 = '5000', games_128 = '8100'
  where name = 'TrimUI Brick';
