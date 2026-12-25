// ⚠️ ВНИМАНИЕ: Partytown ЗАПРЕЩЁН — не возвращайте его. См. CLAUDE.md → раздел «Запрещённые зависимости»
import { defineConfig, fontProviders } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import node from '@astrojs/node';
import sitemap from '@astrojs/sitemap';
import compress from '@playform/compress';
import htmlMinifyCached from './scripts/html-minify-cached.mjs';
import pruneInlineCss from './scripts/prune-inline-css.mjs';
import icon from 'astro-icon';
import { canonicalNodeStandaloneEntry } from './scripts/canonical-node-adapter.mjs';

// SKIP_COMPRESS=1 выключает минификацию. Нужен первому проходу build.sh: тот проход
// существует только чтобы отрендерить статьи для gen-articles.mjs, его dist/ никуда
// не едет — а compress стоит ~74с (замер по логу CI 14.08.2026: он один занимает 148с
// из 210с двухпроходной сборки, тогда как сам astro build — ~30с за проход).
// gen-articles.mjs парсит результат по маркерам-атрибутам (data-rss-strip,
// data-article-subtitle) и сам нормализует пробелы, поэтому минифицирован вход
// или нет — ему безразлично.
const SKIP_COMPRESS = process.env.SKIP_COMPRESS === '1';

export default defineConfig({
  site: 'https://aidacamp.ru',
  adapter: node({ mode: 'standalone' }),
  // CSRF-проверка Origin (checkOrigin, дефолт true) снова включена. В апреле (bf40ff3f)
  // её выключили: за nginx-прокси Astro без allowedDomains не доверяет X-Forwarded-Proto,
  // строил URL как http://aidacamp.ru, Origin https://… не совпадал → 403 на form-POST.
  // allowedDomains — доверяем Host/X-Forwarded-Proto только для наших доменов
  // (astro/core/app/validate-headers.js; сверка с доками 08.09.2026). Smoke §3 проверяет
  // оба случая: свой Origin проходит, чужой получает 403.
  security: {
    allowedDomains: [
      { hostname: 'aidacamp.ru', protocol: 'https' },
      { hostname: 'dev.aidacamp.ru', protocol: 'https' },
    ],
  },
  integrations: [
    canonicalNodeStandaloneEntry(),
    // Иконки — astro-icon (Iconify-набор Bootstrap Icons, inline SVG, без блокирующего
    // CSS). include: весь набор bi — это только серверный реестр, в HTML попадают лишь
    // использованные иконки; список-манифест здесь не нужен (CI 08.09.2026: три иконки в
    // разметке не были в манифесте и раньше молча рендерились пустыми, а astro-icon роняет
    // сборку — незнакомое имя теперь ловится на билде). icons-manifest.json остаётся
    // источником только для legacy icons.css (портал/стафф и иконки из JS-строк).
    icon({
      include: { bi: ['*'] },
      iconDir: 'src/styles/custom-icons', // blocks, phone-x — кастомные SVG, в Iconify их нет
    }),
    // Стабильные имена server-чанков (без content-hash). SSR-серверу кэш-бастинг
    // не нужен (Node читает файлы с диска при старте), а хэш в имени ломал
    // rsync-дельту при деплое: манифест-чанк ~150MB каждую сборку получал новое
    // имя (в манифесте есть случайный key server islands) → rsync видел «новый
    // файл» и гнал все ~150MB по сети (Matched data: 0). Со стабильными именами
    // rsync делает дельта-передачу — уезжают только изменённые байты (~0.1MB).
    // Client-бандл НЕ трогаем: браузерам хэш в имени обязателен для кэша.
    // Замер 2026-07-03: rsync шага SSR 152.5MB → 93KB (Matched data: 152.4MB).
    {
      name: 'stable-server-chunk-names',
      hooks: {
        'astro:build:setup'({ vite, target }) {
          if (target !== 'server') return;
          vite.build ??= {};
          vite.build.rollupOptions ??= {};
          const ro = vite.build.rollupOptions;
          const patch = (out) => ({ ...out, chunkFileNames: 'chunks/[name].mjs' });
          ro.output = Array.isArray(ro.output)
            ? ro.output.map(patch)
            : patch(ro.output ?? {});
        },
      },
    },
    sitemap({
      // Исключаем служебные и тестовые страницы из sitemap.xml
      // /admin/* — админка загрузки фото, /попробовать/ — внутренняя страница
      filter: (page) =>
        !page.includes('/widgets/') &&
        !page.includes('/admin/') &&
        !page.includes('/portal/') && // приватный портал (302→login) — не в публичной карте
        !page.includes('/попробовать/') &&
        !page.includes('/%D0%BF%D0%BE%D0%BF%D1%80%D0%BE%D0%B1%D0%BE%D0%B2%D0%B0%D1%82%D1%8C/') &&
        !page.includes('/demo/') &&
        !page.includes('/dashboard/') &&
        !page.includes('/ask-test/') &&
        !page.includes('/ask/') &&
        !page.includes('/ai-studio/') &&
        !page.includes('/blog/') &&
        // noindex-страницы: карта не должна их звать (смешанный сигнал Яндексу).
        // reiting-detskih-lager* — оба варианта (ej/ey), оба noindex; reiting-it-* НЕ трогаем (индексируемая).
        !page.includes('/onboarding/') &&
        !page.includes('/stati/reiting-detskih-lager') &&
        // noindex={true} + canonical → /lager-istra/ (донор-дубль, консолидация с живой
        // страницей), но не попадал в этот фильтр → висел одновременно в Sitemap и под
        // noindex — смешанный сигнал. Labrika 24.07.2026.
        !page.includes('/detskiy-lager-istra-moskovskaya-oblast/') &&
        // 13 программатик-клонов (owner-решение 24.07.2026, диагностика в
        // labrika-full-recs/errors-plan): 84.5–97.7% построчного совпадения между
        // собой, 7 из 13 — 0 просмотров за год, ни один не ранжируется по своему же
        // ключу (Яндекс выбирает другую страницу сайта). noindex={true} проставлен,
        // здесь синхронно исключаем из sitemap.
        !page.includes('/python-dlya-detey/') &&
        !page.includes('/3d-modelirovanie-obuchenie-dlya-detey/') &&
        !page.includes('/lager-dlya-detey/') &&
        !page.includes('/lager-dlya-rebenka-v-gorode/') &&
        !page.includes('/detskie-lagerya/') &&
        !page.includes('/nazvanie-lagerey-v-moskve/') &&
        !page.includes('/lager-s-angliyskim-yazykom-v-podmoskove/') &&
        !page.includes('/kompensatsiya-za-detskiy-lager-v-moskve/') &&
        !page.includes('/promt-dlya-neyroseti-dlya-detey/') &&
        !page.includes('/podmoskovnye-lagerya-dlya-detey/') &&
        !page.includes('/it-lager-dlya-podrostkov/') &&
        !page.includes('/skolko-stoit-lager-dlya-rebenka/') &&
        !page.includes('/scratch-programmirovanie-dlya-detey/') &&
        !page.includes('/fortune-success/') && // thank-you страница оплаты, noindex
        !page.includes('/staff/') && // внутренний конструктор смен, доступ по cookie, noindex
        !page.includes('/foto/') && // фото по сменам с фильтром по ребёнку, noindex — см. docs/superpowers/specs/2026-08-03-shift-photo-filter-design.md
        !page.includes('/audit-portal') && // внутренние security/audit-дашборды, noindex
        !page.includes('/prototype/') && // черновики-прототипы, noindex
        !page.includes('/r/') && // персонализированная страница для возвратников (рассылка), не для органики
        // /p/<lid>/ — персональная памятка по ссылке из CRM (noindex, nofollow): в публичной
        // карте ей не место. Google Search Console 26.09.2026: «URL неизвестен Google».
        !/^https:\/\/aidacamp\.ru\/p\//.test(page) &&
        // /shifts/shift-1/ и /shifts/shift-2/ — завершённые смены, nginx отдаёт 301 на
        // /kak-proshla-smena-N/ (sitemap не должен вести на редирект). GSC 26.09.2026.
        !/^https:\/\/aidacamp\.ru\/shifts\/shift-(1|2)\/?$/.test(page) &&
        // Ещё три адреса, на которые nginx отдаёт 301 (аудит 25.10.2026): /lager-na-iyun/ →
        // /lager-na-leto/, обе статьи про игровую зависимость → kak-izbavitsya-ot-zavisimosti-ot-igr.
        !/^https:\/\/aidacamp\.ru\/(lager-na-iyun|stati\/igromaniya-u-detej|stati\/zavisimost-ot-kompyuternyh-igr)\/?$/.test(page) &&
        !page.includes('/smena-taymlayn/') && // персонализированный таймлайн смены (ссылка родителям), не для органики
        !page.includes('/leto-dlya-sebya/') && // noindex={true}, лендинг только под РСЯ (глэмпинги/отели), не для органики
        !page.includes('/privacy-policy/') && // noindex, follow — политика конфиденциальности, не для органики
        !page.includes('/press/') && // noindex — страница для прессы, не для органики
        !page.includes('/partners/') && // закрытый B2B-портал по прямой ссылке (noindex, nofollow)
        // noindex + лежала в sitemap = смешанный сигнал; внутренняя витрина призов за
        // лагерные рубли, ссылка только из портала. Labrika 07.08.2026 (sitemap-сироты).
        !page.includes('/vitrina/') &&
        // /video/<slug>/ — карточки под одно видео для расшаривания в переписке (owner
        // 30.07.2026), не для органики. /video/ (хаб-листинг) НЕ трогаем — он индексируемый.
        !/^https:\/\/aidacamp\.ru\/video\/[^/]+\/?$/.test(page) &&
        // Редирект-стабы и битые страницы — НЕ в sitemap (иначе смешанный сигнал
        // Яндексу: карта говорит «индексируй», страница — noindex/редирект → тормозит перенос)
        !/\/(deti-otdokhnuli-v-letnikh-lageryakh|detskie-letnie-lagerya-v-podmoskove|detskie-ozdorovitelnye-lagerya-2026|detskiy-letniy-lager-v-podmoskove|detskiy-ozdorovitelnyy-lager|kanikuly-otdykh-v-lagere|kupit-putevku-v-lager-2026|kupit-putevku-v-lager|lager-letniy-na-20-dney|lager-v-podmoskove-na-leto-2026-nedorogo|lagerya-v-podmoskove-na-leto-dlya-podrostkov|letnie-lagerya-podmoskove|letnie-lagerya|letniy-lager-dlya-detey-v-moskve|letniy-lager-v-moskve|luchshie-detskie-lagerya-podmoskovya|luchshie-lagerya-v-podmoskove|mesta-v-letniy-lager|nedorogoy-letniy-lager-dlya-detey-v-podmoskove|ob-organizacii-otdyha-detej-i-ozdarovleniya|popali-v-letniy-lager|programma-smeny|putevka-v-detskiy-lager-letom|putevka-v-lager-v-podmoskove-2026|putevki-v-detskiy-lager-na-leto-2026|fortune-fail|smena2-editor|gde-poluchit-spravku-079u-dlya-lagerya|lager-elochki-domodedovo|lager-petrushka-v-podmoskove|lager-vshe-dlya-shkolnikov-2026|lagerya-za-granitsu-dlya-podrostkov|mos-ru-detskiy-lager|nalogovyy-vychet-za-detskiy-lager|neo-kemp-detskiy-lager|rozendorf-detskiy-lager|skolko-delaetsya-spravka-079u-dlya-lagerya|skolko-deystvuet-spravka-079u-dlya-lagerya|sportzaniya-lager-v-podmoskove|strannyy-detskiy-lager|terra-nostra-shatura-detskiy-lager|lager-na-vesennie-kanikuly-2026|lager-na-osenie-kanikuly|lager-na-leto-2026|lager-na-leto-2027|lager-na-zimnie-kanikuly|spravka-079u-dlya-lagerya-obrazets)\/?$/.test(page),
      // lastmod не публикуем без надёжной даты существенного изменения URL.
      // Дата сборки одинакова для всех страниц и делает сигнал недостоверным.
      // priority: P1=0.9, P2=0.7, P3=0.5 (на основе SEO-архитектуры 2026)
      serialize(item) {
        // P1: главные коммерческие страницы (высокая частота, высокая конкурентность)
        const P1_EXACT = [
          '/', '/ceny', '/detskiy-lager', '/it-camp',
          '/lager-v-podmoskove', '/lager-na-leto',
          '/kompyuternyy-lager', '/nalogovyj-vychet',
        ];

        // P2: возрастные + тематические + гео + регистрация (среднечастотные кластеры)
        const P2_EXACT = ['/zapisatsya', '/lager-programmirovaniya'];
        const P2_PREFIXES = [
          '/lager-', '/it-', '/python-', '/minecraft-', '/roblox-',
          '/scratch-', '/ai-', '/3d-', '/kompyuternyy-', '/kupit-', '/putevka-',
          '/luchshie-', '/zagorodnyj-', '/ozdorovitelnyj-', '/letnyj-',
          '/obrazovatelnyj-', '/tematicheskiy-', '/proverennyj-',
        ];

        const url = new URL(item.url);
        const path = url.pathname.replace(/\/$/, '') || '/';

        if (P1_EXACT.includes(path)) {
          item.priority = 0.9;
          item.changefreq = 'weekly';
        } else if (P2_EXACT.includes(path) || P2_PREFIXES.some(p => path.startsWith(p))) {
          item.priority = 0.7;
          item.changefreq = 'monthly';
        } else if (path.startsWith('/stati/')) {
          item.priority = 0.6;
          item.changefreq = 'monthly';
        } else {
          item.priority = 0.5;
          item.changefreq = 'monthly';
        }

        return item;
      },
    }),
    // HTML минифицируем сами, с кэшем по содержимому (scripts/html-minify-cached.mjs):
    // у compress это 74с на КАЖДУЮ сборку по всем 344 страницам, хотя типичная правка
    // задевает единицы. CSS/JS оставлены ему — там 32 и 110 файлов и экономия 5.28 КБ
    // и 7.7 КБ, отдельный кэш не окупается.
    // Сначала вырезаем из встроенного <style> правила, которым на странице нечего
    // стилизовать (scripts/prune-inline-css.mjs), потом минифицируем уже урезанное.
    pruneInlineCss(),
    htmlMinifyCached(),
    ...(SKIP_COMPRESS ? [] : [compress({
      CSS: true,
      HTML: false,
      JavaScript: true,
      Image: false,
      SVG: false,
      // @playform/pipe матчит строки как RegExp — glob-строка 'metodichki/**' роняет билд («Nothing to repeat»)
      Exclude: [/metodichki\//, /demo\//],
    })]),
  ],
  // Шрифты — Fonts API (Astro 6): @font-face, preload и fallback с подогнанными метриками
  // генерирует Astro; в head — <Font cssVariable="--font-inter" />. Файлы в src/assets/fonts
  // (не public/: иначе дублируются в сборке). Сабсеты latin/cyrillic — те же unicode-range,
  // что были в ручных @font-face в global.css (сверка с доками 08.09.2026).
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Inter',
      cssVariable: '--font-inter',
      fallbacks: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      options: {
        variants: [
          { weight: '100 900', style: 'normal', src: ['./src/assets/fonts/inter-latin.woff2'], display: 'swap', unicodeRange: ['U+0000-00FF', 'U+0131', 'U+0152-0153', 'U+02BB-02BC', 'U+02C6', 'U+02DA', 'U+02DC', 'U+2000-206F', 'U+2074', 'U+20AC', 'U+2122', 'U+2191', 'U+2193', 'U+2212', 'U+2215', 'U+FEFF', 'U+FFFD'] },
          { weight: '100 900', style: 'normal', src: ['./src/assets/fonts/inter-cyrillic.woff2'], display: 'swap', unicodeRange: ['U+0400-045F', 'U+0490-0491', 'U+04B0-04B1', 'U+2116'] },
        ],
      },
    },
  ],
  devToolbar: { enabled: false },
  // Prefetch страниц по наведению (Astro встроенный, guides/prefetch). prefetchAll — все
  // внутренние ссылки без разметки; hover не срабатывает на тач, для мобильного меню
  // стоит data-astro-prefetch="viewport" в MobileMenu.astro. Astro сам откатывается на
  // tap при data-saver / медленной сети. Safari требует кэш-заголовков на HTML — у прода
  // на HTML no-cache, там prefetch не даёт выигрыша (сверка с доками 08.09.2026).
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  vite: {
    plugins: [tailwindcss()],
    build: {
      // P2: убираем ненужные полифиллы (Legacy JavaScript −10KB в PageSpeed)
      // esnext = нет транспиляции под старые браузеры, только современный синтаксис
      target: 'esnext',
    },
  },
  build: {
    // История: в мае 2026 при 'auto' Base.css 37KB уходил на CDN (cross-origin) и
    // блокировал рендер 1350мс → переключили на 'always' (CSS в <style> в HTML).
    // 2026-07-03: CDN отключён — вернули 'auto': CSS отдаётся same-origin с
    // иммутабельным кэшем, HTML худеет на сотни KB, SSR-манифест 148MB → ~4MB.
    // 2026-09-11: снова 'always'. При 'auto' с 357 страницами Vite/Rollup стабильно
    // (не гонка — воспроизводилось детерминированно, concurrency тут ни при чём,
    // проверено отдельно) отдавал общий Tailwind-чанк (global.css, тянется через
    // Base.astro у ВСЕХ страниц) только части HTML — например странице /status/,
    // а не главной. Прод простоял без стилей: ни preflight, ни одной утилиты на
    // /, /ceny/ и остальных «непобедивших» страницах. inlineStylesheets: 'always'
    // кладёт CSS прямо в каждый HTML — зависимости от того, какой странице
    // достанется общий чанк, больше нет. HTML разово потяжелеет — цена меньше,
    // чем сайт без стилей.
    inlineStylesheets: 'always',
    // CDN отключён: cross-origin overhead (DNS+TCP+TLS к huhodirekeka.begetcdn.cloud)
    // замедляет LCP с 1.6s до 3.7s на мобильном тесте. Сервер в России → CDN не даёт
    // выигрыша в latency, только overhead. Откат 2026-05-24.
    // Параллельная сборка страниц — дефолт Astro=1 (только 1 ядро). У нас 357 страниц
    // и 8 ядер на сборочной машине, было 112% CPU. Тестируем 4 (кейс на 12 ядрах — оптимум).
    concurrency: 4,
  },
});
