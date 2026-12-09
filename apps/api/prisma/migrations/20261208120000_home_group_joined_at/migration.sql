-- Дата входу в домашню групу + дозаписування пропусків за минулий період.
--
-- Навіщо: відвідуваність рахувалася по наявних відмітках, а відсутність рядка
-- означала «невідомо». Лідери, які відмічали тільки присутніх, виходили на 100%
-- відвідуваності, а ті, хто сумлінно ставив «не був», — на 50%. З цієї міграції
-- порожніх клітинок у минулому не лишається, а щоб це не перетворилося на брехню
-- у другий бік, спершу треба знати, відколи людина в групі: зустрічі до її приходу
-- не є її пропусками.

-- 1. Саме поле.
ALTER TABLE "people" ADD COLUMN IF NOT EXISTS "home_group_joined_at" DATE;

-- 2. Дата входу для тих, хто вже в групах.
--
-- Беремо найранішу власну відмітку людини в її групі: це не вигадана дата, а слід
-- того, коли людина там уперше з'явилася. Кому не ставили жодної відмітки — 18.11,
-- день, коли заїхав список домашніх груп: саме тоді ми дізналися, що вони в групі.
-- Сьогоднішню дату тут ставити не можна — усі наявні зустрічі виявилися б раніше
-- за дату входу, і вся історія відвідуваності згоріла б як «ще не в групі».
UPDATE "people" p
SET "home_group_joined_at" = COALESCE(
  (
    SELECT min(g."starts_at")::date
    FROM "attendances" a
    JOIN "gatherings" g ON g."id" = a."gathering_id"
    WHERE a."person_id" = p."id" AND g."home_group_id" = p."home_group_id"
  ),
  DATE '2026-11-18'
)
WHERE p."home_group_id" IS NOT NULL AND p."home_group_joined_at" IS NULL;

-- 3. Кого не відмітили — тому «не був».
--
-- Лідера група пропускає: Тоня не відмітила себе на 4 зустрічах із 5, Єгор — на
-- обох своїх. Поставити їм «не був» означало б записати лідерів відсутніми на
-- зустрічах, які вони самі й вели. «Був» вигадувати теж не можна — Софія один раз
-- відмітила себе відсутньою, тобто лідери справді іноді пропускають свою групу.
-- Тому історію лідера лишаємо порожньою, а з цього дня він у списку як усі.
INSERT INTO "attendances" ("id", "gathering_id", "person_id", "status", "marked_by_name", "updated_at")
SELECT gen_random_uuid()::text, g."id", p."id", 'ABSENT', 'Дозаписано при переході на повне відмічання', CURRENT_TIMESTAMP
FROM "people" p
JOIN "home_groups" hg ON hg."id" = p."home_group_id"
JOIN "gatherings" g ON g."home_group_id" = p."home_group_id"
LEFT JOIN "attendances" a ON a."gathering_id" = g."id" AND a."person_id" = p."id"
WHERE a."id" IS NULL
  AND p."home_group_joined_at" IS NOT NULL
  AND g."starts_at"::date >= p."home_group_joined_at"
  AND hg."leader_id" IS DISTINCT FROM p."id"
ON CONFLICT ("gathering_id", "person_id") DO NOTHING;
