import { Check, Copy, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui';
import { getApiErrorMessage } from '@/lib/api-error';
import { getFullName } from '@/lib/format';
import type { User } from '@/services';

import { useTelegramLink } from './hooks';

/**
 * Привʼязка телеграма до облікового запису.
 *
 * Пароля в мініапі немає навмисно: лідери заходять з телефона, а стартовий
 * пароль у всіх однаковий. Натомість адміністратор видає одноразове посилання,
 * лідер тисне його у своєму телеграмі — і далі вхід відбувається підписом, який
 * телеграм перевіряє сам.
 */
export const TelegramLinkDialog = ({ user, children }: { user: User; children: ReactNode }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { issueLink, unlink, isIssuing, isUnlinking } = useTelegramLink();

  const linked = user.telegramId != null && user.telegramId !== '';

  const onOpenChange = (next: boolean) => {
    setIsOpen(next);

    // Код живе добу, але показувати вчорашній при наступному відкритті не варто:
    // адміністратор має бачити те, що щойно видав.
    if (!next) {
      setLink(null);
      setCopied(false);
    }
  };

  const onIssue = async () => {
    try {
      const issued = await issueLink(user.id);

      setLink(issued.url);
      setCopied(false);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося створити посилання'));
    }
  };

  const onCopy = async () => {
    if (link === null) return;

    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      toast.error('Не вдалося скопіювати — виділіть посилання вручну');
    }
  };

  const onUnlink = async () => {
    try {
      await unlink(user.id);
      toast.success('Телеграм відвʼязано');
      setIsOpen(false);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Не вдалося відвʼязати телеграм'));
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Телеграм — {getFullName(user)}</DialogTitle>
          <DialogDescription>
            {linked
              ? `Привʼязано${user.telegramUsername == null ? '' : ` до @${user.telegramUsername}`}. Лідер заходить у мініап без пароля.`
              : 'Надішліть лідеру це посилання. Він відкриє його у своєму телеграмі — і зможе заходити в мініап без пароля.'}
          </DialogDescription>
        </DialogHeader>

        {link === null ? null : (
          <div className="grid gap-2">
            <code className="bg-surface-sunken text-ink-soft rounded-md px-3 py-2 text-[12.5px] break-all">
              {link}
            </code>
            <p className="text-ink-faint text-[11.5px]">Посилання одноразове й діє добу.</p>
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          {linked ? (
            <Button type="button" variant="outline" onClick={onUnlink} disabled={isUnlinking}>
              {isUnlinking ? 'Відвʼязуємо…' : 'Відвʼязати'}
            </Button>
          ) : (
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Закрити
              </Button>
            </DialogClose>
          )}

          {link === null ? (
            <Button type="button" onClick={onIssue} disabled={isIssuing}>
              <Send />
              {isIssuing ? 'Готуємо…' : linked ? 'Нове посилання' : 'Створити посилання'}
            </Button>
          ) : (
            <Button type="button" onClick={onCopy}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Скопійовано' : 'Скопіювати'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
