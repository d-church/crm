import { useEffect, useRef, useState } from 'react';

import { webApp } from './telegram';

/**
 * Головна кнопка телеграма як кнопка «Зберегти».
 *
 * Своя кнопка внизу сторінки на телефоні програє: її перекриває клавіатура, вона
 * тікає при гортанні, і до неї треба долистати. Телеграмівська намальована поверх
 * вікна й завжди на місці.
 *
 * Обробник тримаємо в ref і підписуємося один раз: `onClick` у телеграма — це
 * список підписників, і передпідписка на кожен рендер залишала б там десятки
 * мертвих замикань, кожне зі своїм застарілим станом.
 *
 * Повертає, чи кнопка взагалі є: скрипт телеграма вантажиться з їхнього домену,
 * і якщо він не доїхав, екран мусить показати власну кнопку збереження.
 */
export const useMainButton = ({
  text,
  visible,
  disabled = false,
  progress = false,
  onClick,
}: {
  text: string;
  visible: boolean;
  disabled?: boolean;
  progress?: boolean;
  onClick: () => void;
}): boolean => {
  const [present] = useState(() => webApp()?.MainButton !== undefined);
  const handler = useRef(onClick);

  // Оновлюємо після рендера, а не під час нього: під час рендера React ще має
  // право викинути роботу й порахувати все наново.
  useEffect(() => {
    handler.current = onClick;
  });

  useEffect(() => {
    const button = webApp()?.MainButton;

    if (button === undefined) return;

    const fire = () => handler.current();

    button.onClick(fire);

    return () => {
      button.offClick(fire);
      button.hide();
    };
  }, []);

  useEffect(() => {
    const button = webApp()?.MainButton;

    if (button === undefined) return;

    button.setText(text);

    if (disabled) button.disable();
    else button.enable();

    if (progress) button.showProgress(true);
    else button.hideProgress();

    if (visible) button.show();
    else button.hide();
  }, [text, visible, disabled, progress]);

  // Рахуємо один раз: скрипт або був на момент завантаження сторінки, або ні.
  return present;
};
