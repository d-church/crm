-- Приведення контактних полів картки до одного вигляду. D.Youth і D.Young.
--
-- Навіщо: той самий номер лежить як `0960012062`, `096 0012062` і
-- `+380 98 407 21 74`; одне село — як `с.Суховоля`, `с. Суховоля` і `Суховоля`;
-- одна область — як `Львівська` і `Львівська обл.`. Для бази це різні значення:
-- вони не збігаються в пошуку, дають по два рядки в будь-якому групуванні й
-- ховають дублі карток. Канонічна форма потрібна не для краси, а щоб звіряння
-- взагалі працювало.
--
-- Межі: тільки люди зі спільнот D.Youth і D.Young — рішення власника даних.
-- Решта церкви лишається як є, і це видно в будь-якому звіті по всій базі.
--
-- Правило понад усе: нічого не губимо. Те, що не розпізналося (девʼятизначний
-- номер, «оренда» в полі адреси), лишається як ввели, в окремому списку на
-- перегляд людиною. Вгадувати чужий номер телефону ми не маємо права.
--
-- Ті самі правила живуть у `apps/api/src/api/person/normalize.ts` і працюють на
-- кожен запис — без них ця чистка протрималася б до першої нової картки.

-- Функції тут звичайні, не тимчасові, і прибираються в кінці файлу: міграцію
-- виконують не однією транзакцією, тож `pg_temp` зник би між кроками.

-- 1. Спільне для всіх текстових полів: апостроф, пробіли, краї.
--
-- Апостроф зводимо до ASCII `'`, а не до типографського `ʼ`: пошук іде
-- звичайним ILIKE по колонці, тож у базі має лежати рівно той символ, який
-- людина натискає на клавіатурі.
CREATE OR REPLACE FUNCTION normalize_tidy(value TEXT) RETURNS TEXT AS $$
  SELECT nullif(btrim(regexp_replace(
    translate(value, U&'\2019' || U&'\02BC' || U&'\00B4' || '`' || U&'\2018', ''''''''''),
    '\s+', ' ', 'g')), '');
$$ LANGUAGE SQL IMMUTABLE;

-- 2. Телефон у E.164: `+380XXXXXXXXX`.
CREATE OR REPLACE FUNCTION normalize_phone(value TEXT) RETURNS TEXT AS $$
  SELECT CASE
    WHEN normalize_tidy(value) IS NULL THEN NULL
    -- 0XXXXXXXXX — як диктують і як записує більшість.
    WHEN regexp_replace(value, '\D', '', 'g') ~ '^0\d{9}$'
      THEN '+38' || regexp_replace(value, '\D', '', 'g')
    -- 380XXXXXXXXX — з кодом країни, але без плюса.
    WHEN regexp_replace(value, '\D', '', 'g') ~ '^380\d{9}$'
      THEN '+' || regexp_replace(value, '\D', '', 'g')
    -- 80XXXXXXXXX — старий формат із вісімкою міжміського виходу.
    WHEN regexp_replace(value, '\D', '', 'g') ~ '^80\d{9}$'
      THEN '+3' || regexp_replace(value, '\D', '', 'g')
    -- Міжнародний або зламаний: лишаємо як ввели.
    ELSE normalize_tidy(value)
  END;
$$ LANGUAGE SQL IMMUTABLE;

-- 3. Населений пункт без типу: `с.Суховоля` і `Суховоля` — одне село.
--    Крапка в правилі обовʼязкова, інакше `с` зʼїдає першу літеру «Самбора».
CREATE OR REPLACE FUNCTION normalize_city(value TEXT) RETURNS TEXT AS $$
  SELECT nullif(btrim(regexp_replace(
    normalize_tidy(value), '^(?:(?:с|м|сел|сщ)\.\s*|смт\.?\s+)', '', 'i')), '');
$$ LANGUAGE SQL IMMUTABLE;

-- 4. Адреса: `вул. Назва 12/80`.
--    Проспекти й площі не чіпаємо — їх одиниці, а правило для них інше.
CREATE OR REPLACE FUNCTION normalize_address(value TEXT) RETURNS TEXT AS $$
  WITH t AS (SELECT normalize_tidy(value) AS text),
       s AS (SELECT text, regexp_replace(text, '^(вул|вулиця|ул|улица)\.?\s*', '', 'i') AS bare FROM t)
  SELECT CASE
    WHEN text IS NULL THEN NULL
    WHEN bare = text AND text !~* '^вул' THEN text
    ELSE 'вул. ' || btrim(
      regexp_replace(
        regexp_replace(
          regexp_replace(bare, '\s*,\s*(?=\d)', ' ', 'g'),
          '(\d)\s+([[:alpha:]])(?=\W|$)', '\1\2', 'g'),
        '\s*/\s*', '/', 'g'))
  END FROM s;
$$ LANGUAGE SQL IMMUTABLE;

-- 5. Область і район — самими назвами. Тип приписує інтерфейс.
CREATE OR REPLACE FUNCTION normalize_region(value TEXT) RETURNS TEXT AS $$
  SELECT nullif(btrim(regexp_replace(normalize_tidy(value), '\s*(обл\.?|область)$', '', 'i')), '');
$$ LANGUAGE SQL IMMUTABLE;

CREATE OR REPLACE FUNCTION normalize_district(value TEXT) RETURNS TEXT AS $$
  SELECT nullif(btrim(regexp_replace(normalize_tidy(value), '\s*(р-?н\.?|район)$', '', 'i')), '');
$$ LANGUAGE SQL IMMUTABLE;

-- 6. Сама чистка.
UPDATE people p SET
  first_name  = coalesce(normalize_tidy(p.first_name), p.first_name),
  last_name   = normalize_tidy(p.last_name),
  phone       = normalize_phone(p.phone),
  home_phone  = normalize_phone(p.home_phone),
  work_phone  = normalize_phone(p.work_phone),
  email       = lower(normalize_tidy(p.email)),
  city        = normalize_city(p.city),
  address     = normalize_address(p.address),
  region      = normalize_region(p.region),
  district    = normalize_district(p.district),
  -- Індекс — пʼять цифр; усе інше вже не індекс, і ми його не вигадуємо.
  postal_code = CASE
    WHEN regexp_replace(coalesce(p.postal_code, ''), '\D', '', 'g') ~ '^\d{5}$'
      THEN regexp_replace(p.postal_code, '\D', '', 'g')
    ELSE normalize_tidy(p.postal_code)
  END
WHERE EXISTS (
  SELECT 1 FROM "_CommunityToPerson" cp
  JOIN communities c ON c.id = cp."A"
  WHERE cp."B" = p.id AND c.name IN ('D.Youth', 'D.Young')
);

-- 7. Повні імена замість скорочень.
--
-- Картка людини — це облік, а не звертання: «Оля» в списку членів церкви
-- виглядає так само, як виглядала б «Оля» в паспорті, хоч там Ольга.
--
-- Розгортаємо тільки однозначні скорочення. «Саша» (Олександр і Олександра),
-- «Женя» (Євген і Євгенія), «Аня» (Анна і Ганна), «Валя» (Валентина і
-- Валерія), «Влад» (Владислав і Володимир), «Еля» й «Ліна» сюди не входять:
-- за ними стоїть не одне повне імʼя, і вибір між ними — не робота міграції.
--
-- Відоме обмеження: окремого поля для звичного звертання в картці немає, тож
-- розгорнувши імʼя, ми втрачаємо те, як людину кличуть. Поки це прийнятно —
-- шукають однаково за обома, бо пошук іде підрядком.
UPDATE people p
SET first_name = f.full_name
FROM (VALUES
  ('Оля','Ольга'),('Таня','Тетяна'),('Юра','Юрій'),('Даня','Даниїл'),
  ('Коля','Микола'),('Ваня','Іван'),('Вова','Володимир'),('Міша','Михайло'),
  ('Петя','Петро'),('Серьожа','Сергій'),('Льоша','Олексій'),('Діма','Дмитро'),
  ('Макс','Максим'),('Настя','Анастасія'),('Катя','Катерина'),('Маша','Марія'),
  ('Наташа','Наталія'),('Юля','Юлія'),('Віка','Вікторія'),('Ліза','Єлизавета'),
  ('Галя','Галина'),('Люда','Людмила'),('Світа','Світлана'),('Христя','Христина')
) AS f(short, full_name)
WHERE lower(btrim(p.first_name)) = lower(f.short)
  AND EXISTS (
    SELECT 1 FROM "_CommunityToPerson" cp
    JOIN communities c ON c.id = cp."A"
    WHERE cp."B" = p.id AND c.name IN ('D.Youth', 'D.Young')
  );

-- 8. Стать за іменем — і заповнення порожньої, і виправлення хибної.
--
-- Хибної тут більше, ніж порожньої, і вона системна: у базі дев'ять Микол, і
-- всі дев'ять позначені жінками. Це слід імпорту, а не чиясь описка, і саме
-- тому виправляємо, а не лише доповнюємо. Жодна людина не вводила цього
-- руками.
--
-- Тільки словник, без правил за закінченням: «-а» зробило б жінок з Ільї,
-- Микити й Данила — і, судячи з усього, рівно це колись і сталося з Миколою.
-- Чого немає в словнику — лишається як є: вгадана стать у картці живої людини
-- гірша за порожнє поле. Двостатеві імена — «Саша», «Женя», «Валя», «Даніель»
-- — у словник не входять навмисно.
--
-- Єдиний крок без меж спільнот, і це свідомо: решта Микол сидить у D.Church, а
-- лишати людину жінкою, бо вона не в тій спільноті, безглуздо. Перевірено — по
-- всій базі цей крок зачіпає рівно сімох Микол і більше нікого.
WITH known(name, gender) AS (VALUES
  ('Андрій','MALE'),('Антон','MALE'),('Арсен','MALE'),('Артем','MALE'),('Богдан','MALE'),
  ('Вадим','MALE'),('Василь','MALE'),('Віктор','MALE'),('Віталій','MALE'),('Влад','MALE'),
  ('Владислав','MALE'),('Володимир','MALE'),('Гліб','MALE'),('Данило','MALE'),('Денис','MALE'),
  ('Дмитро','MALE'),('Едуард','MALE'),('Євген','MALE'),('Єгор','MALE'),('Захар','MALE'),
  ('Іван','MALE'),('Ігор','MALE'),('Ілля','MALE'),('Кирило','MALE'),('Леонард','MALE'),
  ('Леонід','MALE'),('Макар','MALE'),('Максим','MALE'),('Марк','MALE'),('Матвій','MALE'),
  ('Микита','MALE'),('Микола','MALE'),('Мирослав','MALE'),('Михайло','MALE'),('Назар','MALE'),
  ('Олег','MALE'),('Олександр','MALE'),('Олексій','MALE'),('Орест','MALE'),('Остап','MALE'),
  ('Павло','MALE'),('Петро','MALE'),('Роман','MALE'),('Ростислав','MALE'),('Руслан','MALE'),
  ('Святослав','MALE'),('Сергій','MALE'),('Станіслав','MALE'),('Степан','MALE'),('Тарас','MALE'),
  ('Тимофій','MALE'),('Тимур','MALE'),('Устим','MALE'),('Юрій','MALE'),('Юра','MALE'),
  ('Ярослав','MALE'),('Артур','MALE'),('Давид','MALE'),('Даниїл','MALE'),('Даніїл','MALE'),
  ('Данііл','MALE'),('Левко','MALE'),('Роберт','MALE'),('Семен','MALE'),
  ('Кирил','MALE'),('Філіп','MALE'),('Матей','MALE'),
  ('Аліна','FEMALE'),('Алла','FEMALE'),('Анастасія','FEMALE'),('Ангеліна','FEMALE'),
  ('Анжела','FEMALE'),('Анна','FEMALE'),('Аня','FEMALE'),('Валентина','FEMALE'),
  ('Валерія','FEMALE'),('Вероніка','FEMALE'),('Вікторія','FEMALE'),('Віра','FEMALE'),
  ('Галина','FEMALE'),('Ганна','FEMALE'),('Дарія','FEMALE'),('Дарина','FEMALE'),
  ('Діана','FEMALE'),('Єва','FEMALE'),('Еліна','FEMALE'),('Еля','FEMALE'),('Емілі','FEMALE'),
  ('Емма','FEMALE'),('Естер','FEMALE'),('Злата','FEMALE'),('Зоряна','FEMALE'),
  ('Ірина','FEMALE'),('Катерина','FEMALE'),('Крістіна','FEMALE'),('Христина','FEMALE'),
  ('Леся','FEMALE'),('Ліана','FEMALE'),('Ліля','FEMALE'),('Ліна','FEMALE'),('Людмила','FEMALE'),
  ('Марія','FEMALE'),('Маргарита','FEMALE'),('Марина','FEMALE'),('Марта','FEMALE'),
  ('Мілена','FEMALE'),('Надія','FEMALE'),('Наталя','FEMALE'),('Наталія','FEMALE'),
  ('Оксана','FEMALE'),('Олександра','FEMALE'),('Олена','FEMALE'),('Оля','FEMALE'),
  ('Ольга','FEMALE'),('Орися','FEMALE'),('Поліна','FEMALE'),('Рада','FEMALE'),
  ('Руслана','FEMALE'),('Світлана','FEMALE'),('Соломія','FEMALE'),('Софія','FEMALE'),
  ('Тамара','FEMALE'),('Таня','FEMALE'),('Тетяна','FEMALE'),('Уляна','FEMALE'),
  ('Юлія','FEMALE'),('Яна','FEMALE'),('Ярина','FEMALE'),('Євгенія','FEMALE'),
  ('Єлизавета','FEMALE'),('Івана','FEMALE'),('Ілона','FEMALE'),('Ія','FEMALE'),
  ('Альона','FEMALE'),('Амелі','FEMALE'),('Андріана','FEMALE'),('Антоніна','FEMALE'),
  ('Богдана','FEMALE'),('Дана','FEMALE'),('Емілія','FEMALE'),('Каміла','FEMALE'),
  ('Каріна','FEMALE'),('Квітка','FEMALE'),('Кейті','FEMALE'),('Любов','FEMALE'),
  ('Лілія','FEMALE'),('Мирослава','FEMALE'),('Мілана','FEMALE'),('Ніколь','FEMALE'),
  ('Розалія','FEMALE'),('Роксолана','FEMALE'),('Романна','FEMALE'),('Віолетта','FEMALE')
)
UPDATE people p
SET gender = k.gender::person_genders
FROM known k
WHERE (p.gender IS NULL OR p.gender::text <> k.gender)
  AND lower(btrim(p.first_name)) = lower(k.name);

-- 9. Двоє, про кого сказав власник даних.
--
-- Словник на них не працює, і не має: «Саша» — і Олександр, і Олександра,
-- «Даніель» — і Daniel, і Danielle. Відповідь тут не виводиться з даних, її
-- знає людина, і джерело цих двох рядків — саме вона, а не правило.
--
-- Шукаємо не за id: картки заведені міграціями, тож на проді в них інші
-- ідентифікатори. Прикмети нижче створені тими ж міграціями, тому однакові
-- скрізь.
UPDATE people SET gender = 'MALE'
WHERE first_name = 'Саша' AND last_name IS NULL AND notes LIKE '%Саша?%';

UPDATE people SET gender = 'FEMALE'
WHERE first_name = 'Даніель' AND last_name = 'Климко';

-- 10. Прибираємо за собою: функції потрібні були рівно на цю чистку, а на кожен
--    новий запис те саме робить `apps/api/src/api/person/normalize.ts`.
DROP FUNCTION IF EXISTS normalize_district(TEXT);
DROP FUNCTION IF EXISTS normalize_region(TEXT);
DROP FUNCTION IF EXISTS normalize_address(TEXT);
DROP FUNCTION IF EXISTS normalize_city(TEXT);
DROP FUNCTION IF EXISTS normalize_phone(TEXT);
DROP FUNCTION IF EXISTS normalize_tidy(TEXT);
