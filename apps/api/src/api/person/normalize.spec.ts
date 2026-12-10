import {
  normalizeAddress,
  normalizeCity,
  normalizeDistrict,
  normalizeName,
  normalizePersonFields,
  normalizePhone,
  normalizePostalCode,
  normalizeRegion,
  normalizeSearchText,
} from './normalize';

describe('normalizePhone', () => {
  // Усі три форми взяті з бази — це один і той самий спосіб записати номер.
  it.each([
    ['0960012062', '+380960012062'],
    ['096 0012062', '+380960012062'],
    ['+380 96 001 20 62', '+380960012062'],
    ['380960012062', '+380960012062'],
    ['80960012062', '+380960012062'],
    ['(096) 001-20-62', '+380960012062'],
  ])('зводить %s до канонічного вигляду', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it('не вгадує зламаний номер', () => {
    // Девʼять цифр і неіснуючий код. Дописати цифру означало б вигадати
    // чужий номер телефону — краще лишити як є й показати людині.
    expect(normalizePhone('085 095 426')).toBe('085 095 426');
  });

  it('не чіпає міжнародний номер', () => {
    expect(normalizePhone('+48 512 345 678')).toBe('+48 512 345 678');
  });

  it('порожнє значення стає null, а не порожнім рядком', () => {
    expect(normalizePhone('   ')).toBeNull();
  });
});

describe('normalizeName', () => {
  it('прибирає подвійний пробіл', () => {
    expect(normalizeName('Лі  Антоні')).toBe('Лі Антоні');
  });

  it('зводить апостроф до того, який набирають на клавіатурі', () => {
    expect(normalizeName('Юрʼєв')).toBe("Юр'єв");
    expect(normalizeName('Юр’єв')).toBe("Юр'єв");
  });

  it('не чіпає регістр', () => {
    // У прізвищах бувають законні великі літери всередині.
    expect(normalizeName('МакДональд')).toBe('МакДональд');
  });
});

describe('normalizeCity', () => {
  it.each([['с.Суховоля'], ['с. Суховоля'], ['Суховоля'], [' Суховоля ']])(
    '%s — це одне село',
    (input) => {
      expect(normalizeCity(input)).toBe('Суховоля');
    },
  );

  it.each([['Самбір'], ['Миколаїв'], ['Сокаль']])('не їсть першу літеру назви %s', (input) => {
    // Без обовʼязкової крапки правило перетворювало «Суховолю» на «уховолю».
    expect(normalizeCity(input)).toBe(input);
  });

  it('розуміє смт і без крапки', () => {
    expect(normalizeCity('смт Брюховичі')).toBe('Брюховичі');
  });

  it('зводить апостроф', () => {
    expect(normalizeCity('Камʼянка-Бузька')).toBe("Кам'янка-Бузька");
  });
});

describe('normalizeAddress', () => {
  it.each([
    ['вул.Сихівська 5', 'вул. Сихівська 5'],
    ['вул Шухевича 20/7', 'вул. Шухевича 20/7'],
    ['вул. Явірна, 31', 'вул. Явірна 31'],
    ['вул. Вербицького 20 В', 'вул. Вербицького 20В'],
    ['вул.під Голоском 17В / 202', 'вул. під Голоском 17В/202'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeAddress(input)).toBe(expected);
  });

  it('не вигадує тип вулиці там, де його не було', () => {
    // «Садова» без префікса може бути і вулицею, і площею — не дописуємо.
    expect(normalizeAddress('Садова')).toBe('Садова');
  });

  it('не чіпає проспект', () => {
    expect(normalizeAddress('просп. Чорновола 4')).toBe('просп. Чорновола 4');
  });

  it('не склеює номер із наступним словом', () => {
    expect(normalizeAddress('вул. Івана Франка 58')).toBe('вул. Івана Франка 58');
  });
});

describe('normalizeRegion і normalizeDistrict', () => {
  it.each([['Львівська обл.'], ['Львівська область'], ['Львівська']])(
    '%s — одна й та сама область',
    (input) => {
      expect(normalizeRegion(input)).toBe('Львівська');
    },
  );

  it.each([['Пустомитівський р-н'], ['Пустомитівський район'], ['Пустомитівський']])(
    '%s — один і той самий район',
    (input) => {
      expect(normalizeDistrict(input)).toBe('Пустомитівський');
    },
  );
});

describe('normalizePostalCode', () => {
  it('лишає пʼять цифр', () => {
    expect(normalizePostalCode(' 79020 ')).toBe('79020');
  });

  it('не вигадує індекс із того, що на нього не схоже', () => {
    expect(normalizePostalCode('біля пошти')).toBe('біля пошти');
  });
});

describe('normalizeSearchText', () => {
  it('знаходить те, що лежить у базі з ASCII-апострофом', () => {
    expect(normalizeSearchText('Камʼянка')).toBe("Кам'янка");
  });
});

describe('normalizePersonFields', () => {
  it('не чіпає поля, яких не надіслали', () => {
    const fields = { firstName: 'Оля' };

    expect(normalizePersonFields(fields)).toEqual({ firstName: 'Оля' });
    expect('phone' in normalizePersonFields(fields)).toBe(false);
  });

  it('порожній рядок означає «очистити», а не «записати пусте»', () => {
    expect(normalizePersonFields({ phone: '' })).toEqual({ phone: null });
  });

  it('залишає null як null', () => {
    expect(normalizePersonFields({ city: null })).toEqual({ city: null });
  });

  it('чистить усю картку за раз', () => {
    expect(
      normalizePersonFields({
        firstName: ' Оля ',
        lastName: 'Камʼянська',
        phone: '096 0012062',
        city: 'с.Суховоля',
        address: 'вул.Явірна, 31',
        region: 'Львівська обл.',
        district: 'Городоцький р-н',
      }),
    ).toEqual({
      firstName: 'Оля',
      lastName: "Кам'янська",
      phone: '+380960012062',
      city: 'Суховоля',
      address: 'вул. Явірна 31',
      region: 'Львівська',
      district: 'Городоцький',
    });
  });
});
