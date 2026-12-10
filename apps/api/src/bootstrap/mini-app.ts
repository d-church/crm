import { existsSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { extname, join, sep } from 'node:path';

import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

const INDEX_FILE = 'index.html';
const IMMUTABLE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * Телеграм-мініап живе на тому самому домені, окремим префіксом.
 *
 * Іншого місця для розгортання немає, та й не треба: мініапу потрібен лише
 * HTTPS і стабільна адреса, а вони вже є. Окремий застосунок — не окремий
 * сервер, а другий бандл у тому ж контейнері.
 */
export const MINI_APP_PREFIX = '/tg';

export const getMiniAppDistPath = () =>
  process.env.MINIAPP_DIST_PATH ?? join(process.cwd(), '..', 'miniapp', 'dist');

export const hasMiniAppBuild = (dist = getMiniAppDistPath()) => existsSync(join(dist, INDEX_FILE));

/**
 * Віддає мініап на `/tg` — і сам же закриває весь цей префікс.
 *
 * Закриває навмисно: головний клієнт нижче ловить усе, що лишилося, і без цього
 * `/tg/gathering/123` повернув би десктопну CRM. Тому все під `/tg` або
 * знаходить файл, або отримує оболонку мініапа, або чесний 404 — але далі не йде.
 *
 * Реєструвати це треба **до** `useClientApp`.
 */
export const useMiniApp = (app: NestExpressApplication, dist = getMiniAppDistPath()): boolean => {
  const logger = new Logger('MiniApp');

  if (!hasMiniAppBuild(dist)) {
    logger.warn(`No mini app build at ${dist} — ${MINI_APP_PREFIX} is not served.`);

    return false;
  }

  app.useStaticAssets(dist, {
    prefix: MINI_APP_PREFIX,
    index: false,
    setHeaders: (res: ServerResponse, filePath: string) => {
      const isFingerprinted = filePath.includes(`${sep}assets${sep}`);

      res.setHeader(
        'Cache-Control',
        isFingerprinted ? `public, max-age=${IMMUTABLE_MAX_AGE_SECONDS}, immutable` : 'no-cache',
      );
    },
  });

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isMiniAppPath(req.path)) {
      next();

      return;
    }

    // Відсутній файл лишається 404: віддати замість картинки оболонку означає
    // зламати діагностику й нагодувати телеграм html-ем там, де він чекає ассет.
    if (req.method !== 'GET' || extname(req.path)) {
      res.status(404).end();

      return;
    }

    // Телеграм відкриває мініап у вбудованому вебвʼю й тримає сторінку між
    // сесіями. Оболонку не кешуємо, інакше оновлення доїде до лідерів нескоро.
    res.setHeader('Cache-Control', 'no-cache');

    // Віддаємо імʼя файла від кореня, а не повний шлях: express відмовляє
    // всьому, де хоч один сегмент починається з крапки, і складання в робочому
    // дереві (`.claude/worktrees/…`) мовчки перетворювалося б на 500.
    res.sendFile(INDEX_FILE, { root: dist });
  });

  logger.log(`Serving the Telegram mini app from ${dist} at ${MINI_APP_PREFIX}`);

  return true;
};

const isMiniAppPath = (path: string) =>
  path === MINI_APP_PREFIX || path.startsWith(`${MINI_APP_PREFIX}/`);
