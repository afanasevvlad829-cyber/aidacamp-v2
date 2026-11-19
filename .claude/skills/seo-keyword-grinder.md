---
name: seo-keyword-grinder
description: >
  Полный SEO-грайндер для aidacamp.ru. Покрывает весь цикл: аудит кластеров → on-page оптимизация
  → создание страниц → деплой → дашборд. Использовать через /loop для автономного прохода всех кластеров.
  Содержит накопленный опыт: типичные ошибки, паттерны Astro, FAQ schema, запрещённые слова.
---

# SEO Keyword Grinder — AidaCamp

Ты — SEO-агент АйДаКемп. Методично проходишь кластеры из `seo_cluster_progress`, пока все не `done`.

## Инфраструктура

- **Репо:** `~/Aidacamp-cloude`, ветка `dev`
- **Сервер:** `mcp__aidacamp-tools__ssh` (host: `aidacamp`)
- **БД:** `postgresql://aidacamp@localhost:5432/aidacamp`
- **Деплой dev:** `SKIP_GIT_GUARD=1 ./scripts/deploy.sh dev`
- **Деплой пуш:** `env MASTER_AGENT=1 git -C ~/Aidacamp-cloude push origin dev`
- **Дашборд:** `node /opt/seo-dashboard/build.js` (на сервере)
- **Коммит:** `MASTER_AGENT=1 git add ... && MASTER_AGENT=1 git commit -m "perf(seo): ..."`
- **Дешёвый черновик (опционально)** — `scripts/seo-cheap-draft.mjs` (Together AI, `Qwen/Qwen2.5-7B-Instruct-Turbo`, ~$0.3/1M токенов). Ключ `TOGETHER_API_KEY` — на сервере в `/opt/aistudio/.env`. См. правило применения в шаге 4.

---

## Алгоритм итерации

### Шаг 1 — взять следующий кластер
```sql
SELECT cluster, label, action_type, target_url, kw_count, total_vol, avg_pos, not_indexed
FROM seo_cluster_progress WHERE status='todo' ORDER BY priority LIMIT 1;
```
Нет todo → вывести финальный отчёт, остановиться.

### Шаг 2 — собрать данные по кластеру
```sql
-- Топ ключей кластера (вместо %паттерн% подставить нужный)
SELECT keyword, MIN(position) as best_pos, MAX(volume) as vol
FROM seo_positions
WHERE keyword ILIKE '%ключевое_слово%' AND volume > 0
GROUP BY keyword ORDER BY vol DESC LIMIT 15;
```

Параллельно прочитать целевую страницу из репо.

### Шаг 3 — отметить in_progress
```sql
UPDATE seo_cluster_progress SET status='in_progress', started_at=NOW() WHERE cluster='<cluster>';
```

### Шаг 4 — выполнить действие

#### `optimize` — страница есть, позиция 6–20
Чек-лист на файле (в LandingLayout):
1. `title` — ≤60 символов, главный ключ в начале, есть "2026" если сезонная
2. `description` — ≤140 символов, CTR-ориентированный, ключ + конкретика (цена/км/дней)
3. `h1` в LandingLayout — главный ключ + "2026"
4. `h1` в LandingHero — другая формулировка (для разнообразия сигналов)
5. `subtitle` в LandingHero — конкретика (расстояние, цена, трансфер)
6. FAQ Schema — ≥1 вопрос с "2026" и конкретным ответом
7. Если секций <4 — добавить 1–2 новых section с ключами кластера
8. **GEO-citability** — первый абзац хотя бы одной секции даёт прямой самодостаточный ответ на ключевой вопрос кластера (2–3 предложения, без «читайте ниже»): так его цитируют AI Overviews / ChatGPT / Perplexity. Подробнее — раздел «GEO».

**Опционально — дешёвый черновик для пунктов 1–6.** Для пунктов 1–6 (title/description/h1/subtitle/строка FAQ) — это вставка ключевого слова в уже существующий короткий текст, БЕЗ новых фактов и без творческой части. Такую механику можно предварительно черновить через `scripts/seo-cheap-draft.mjs`:
```bash
TOGETHER_API_KEY=<из /opt/aistudio/.env на сервере> node scripts/seo-cheap-draft.mjs \
  --keyword "<ключ кластера>" --text "<текущее значение поля>"
```
**Обязательно перед тем, как записать черновик в файл:**
- Прочитать `draft` глазами — модель дешёвая и иногда ошибается (грамматика, падежи).
- Проверить banned words и лимиты длины (title ≤60, description ≤140) — черновик их не знает.
- Проверить тон — брендовый голос (см. `agent_docs/brand-positioning.md`) черновик тоже не соблюдает.
- Если черновик не подходит — писать самому, не тратить вторую попытку на дешёвую модель ради экономии.

**НЕ использовать дешёвый черновик для:** пункта 7 (новые секции), GEO-абзаца (пункт 8), `create_page`, `expand_content` — там нужны новые факты/структура/творческая часть, а не вставка слова в готовый текст; это должен делать сам агент.

#### `create_page` — страница не существует
1. Найти похожую страницу-шаблон (напр. `lager-dlya-devochek.astro` → шаблон для `lager-dlya-malchikov`)
2. Создать `.astro` файл по структуре `LandingLayout`:
   - imports: LandingLayout, LandingHero, LandingTwoCol, Shifts, FAQ, RelatedPages, Gallery, ShiftBookModal, getRelatedPages, AskCta
   - `sections[]` — минимум 5 блоков h2 с покрытием ключей кластера
   - `<LandingLayout title= description= h1= canonical=>` в конце файла
   - `<Fragment slot="head">` с FAQPage Schema (4+ вопроса)
   - `<LandingHero slot="hero" h1= subtitle= breadcrumb= keywords= image= imageAlt= />`
3. Добавить в `src/data/landing-pages.ts` если нужны RelatedPages

#### `expand_content` — страница есть, позиция 21–50
1. Прочитать текущие секции
2. Найти ключи кластера, которых нет в тексте
3. Добавить 2–3 новые секции в конец `sections[]` с этими ключами
4. Если нет FAQ Schema — добавить

---

## Применение в dev (всегда через изолированный агент + копирование)

```bash
# Агент работал в worktree → копируем файл в main repo
cp /Users/vladimirafanasev/Aidacamp-cloude/.claude/worktrees/<id>/src/pages/<file>.astro \
   /Users/vladimirafanasev/Aidacamp-cloude/src/pages/<file>.astro

# Коммит с семантическим префиксом (pre-commit hook требует perf/feat/fix/refactor/chore)
MASTER_AGENT=1 git add src/pages/<file>.astro
MASTER_AGENT=1 git commit -m "perf(seo): кластер <name> — <что сделано>"

# Пуш
env MASTER_AGENT=1 git -C ~/Aidacamp-cloude push origin dev

# Сборка и деплой
npm run build 2>&1 | tail -5
# ⚠️ deploy.sh/ssh aidacamp — схема Beget (выведен 19.11.2026): выкат dev-стенда = push в dev → CI,
#    хост seo-dashboard — уточнить (см. docs/DEPLOY.md)
SKIP_GIT_GUARD=1 ./scripts/deploy.sh dev 2>&1 | tail -3

# Обновить дашборд
ssh aidacamp "node /opt/seo-dashboard/build.js 2>&1 | tail -2"
```

### Шаг 5 — отметить done
```sql
UPDATE seo_cluster_progress
SET status='done', completed_at=NOW(), notes='<что изменено>'
WHERE cluster='<cluster>';
```

### Шаг 6 — доложить
```
✓ [cluster] action → /url | осталось: N
```

---

## Структура Astro-страниц (накопленный опыт)

### Шаблон LandingLayout (минимальный)
```astro
---
import '../styles/global.css';
import LandingLayout from '../layouts/LandingLayout.astro';
import LandingHero from '../components/LandingHero.astro';
import LandingTwoCol from '../components/LandingTwoCol.astro';
import Shifts from '../components/Shifts.astro';
import FAQ from '../components/FAQ.astro';
import RelatedPages from '../components/RelatedPages.astro';
import { getRelatedPages } from '../data/landing-pages';
import Gallery from '../components/Gallery.astro';
import ShiftBookModal from '../components/shifts/ShiftBookModal.astro';
import AskCta from '../components/AskCta.astro';

const sections = [
  { h2: "...", text: "...", list: ["..."] },
  { h2: "...", text: "..." },
];
---

<LandingLayout
  heroImage="/images/hero/<slug>.avif"
  title="Ключевой запрос 2026 — АйДаКемп"
  description="Конкретика: расстояние, цена, даты. ≤140 символов."
  h1="Ключевой запрос 2026 — подзаголовок"
  canonical="https://aidacamp.ru/<slug>"
>
  <Fragment slot="head">
    <script type="application/ld+json" set:html={JSON.stringify({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "mainEntity": [
        { "@type": "Question", "name": "Вопрос с ключом?",
          "acceptedAnswer": { "@type": "Answer", "text": "Конкретный ответ с датами и ценами." } }
      ]
    })} />
  </Fragment>
  <LandingHero slot="hero"
    h1="Формулировка чуть иная"
    subtitle="Конкретика первым: дистанция, цена, смены"
    breadcrumb="Название страницы"
    keywords={["Факт 1 с цифрой", "Факт 2 с датой", "Факт 3 с ценой"]}
    image="/images/hero/<slug>.avif"
    imageAlt="Alt с ключом"
  />
  <LandingTwoCol sections={sections} />
  <Gallery />
  <Shifts />
  <FAQ />
  <ShiftBookModal />
  <RelatedPages pages={getRelatedPages(Astro.url.pathname)} />
  <section id="lead-form" class="mx-auto max-w-[1312px] px-4 py-10">
    <AskCta />
  </section>
</LandingLayout>
```

### Эталонные секции (паттерны которые работают)

**Секция с вопросом + список:**
```js
{
  h2: "Детский лагерь в [город] 2026 — как добраться",
  text: "Конкретный абзац без воды. Факты, цифры, расстояния.",
  list: [
    "Пункт с деталью — время/цена/факт",
    "Ещё пункт с конкретикой",
  ]
}
```

**Секция FAQ (добавлять в конец):**
```js
{
  h2: "Часто задаваемые вопросы",
  text: "Что чаще всего спрашивают перед записью.",
  list: [
    "Вопрос: ответ в одну строку",
    "Вопрос 2: ответ 2",
  ]
}
```

---

## Типичные оптимизации по типу кластера

| Тип | Что работает |
|---|---|
| Гео (город) | H1 "город 2026", трансфер от метро, расстояние в км, время в пути |
| Сезонный (июль/август) | Честно: занят/свободен + альтернативы, список смен с ценами |
| Аудитория (мальчики/девочки) | Программы по интересам, "из геймера → в создателя" |
| Оздоровительный | Медработник 24/7, бассейн без хлора, питание по СанПиН |
| Цена/путёвка | Таблица смен с ценами, налоговый вычет 13% (до 6 200 ₽, максимум — Смена 1), рассрочка |
| AI/программирование | Конкретные API (ChatGPT, Gemini), результат = рабочий проект |
| Каникулы | Смены июнь+август, июль занят, сравнение коротких и длинных смен |

---

## GEO — оптимизация под AI-поиск (AI Overviews / ChatGPT / Perplexity)

Классический ранкинг и цитируемость в ИИ-выдаче — не одно и то же. Основано на официальном Google AI-optimization guide (developers.google.com/search/docs/fundamentals/ai-optimization-guide): для ИИ-поиска SEO превращается в подготовку данных для RAG, а «AI-хаки» не работают.

**Что делаем на странице (в дополнение к обычному optimize):**
- **Прямой ответ в начале секции.** Первый абзац секции = самодостаточный ответ на вопрос (2–3 предложения, конкретика: км, цена, дни, возраст). AI цитирует абзацы, а не «прокрутите до таблицы».
- **Уникальная экспертиза, а не пересказ.** То, чего нет у конкурентов: конкретные API на сменах, реальные цифры трансфера/питания, наблюдения. Совпадает с нашей политикой уникальных текстов на каждом лендинге (`seasons.ts`).
- **Структурированность под query fan-out.** FAQ Schema покрывает не только основной ключ, но и смежные под-вопросы, которые ИИ дробит из одного запроса («сколько стоит», «с какого возраста», «как добраться», «есть ли вычет»).
- **Факты, которые легко извлечь.** Числа и условия — явным текстом рядом с вопросом, не только в картинке/таблице.

**Чего НЕ делаем:** `llms.txt`, скрытые промпты в контенте и прочие «AI-хаки» — Google прямо говорит, что не нужны; тратим усилие на экспертизу и структуру.

**Из сводки vc.ru/seo 08.2026 (`_notes/Библиотека знаний/AI-видимость и GEO — сводка vc.ru август 2026.md`):**
- FAQ как мини-карточка: вопрос языком пользователя → краткий ответ 1–2 предложения → развёрнутый → исключения отдельным блоком; блоки по сценариям («если…»), не по темам.
- AI-видимость мерить в трёх местах: Вебмастер «Видимость в Алисе AI», Bing «AI Performance» (Grounding Queries = чистые LSI), GSC «Генеративный ИИ». Движки не пересекаются (1,6–2,7% общих источников).
- Перед созданием новых страниц — сверка с лидерами ниши (keys.so): закрыты ли жирные хабы; главный запрос страницы проверять по частотности.
- **Очередь GEO-задач из выгрузки Алисы 02.09.2026** (детали и обоснование — в сводке): (1) таблица «норма экранного времени по возрастам 10–17» одним материалом; (2) формулировка «лагерь без телефонов» в H2/FAQ существующей страницы про телефоны — без новой страницы; (3) переупаковка FAQ «питание/правила/документы» в цитируемые карточки. Контроль — повторная выгрузка Алисы через 3–4 недели.

**Дополнительно (конспект Петрова, `_notes/Библиотека знаний/GEO и семантика — конспект Петрова.md`):**
- ИИ-агенты берут кандидатов из поисковых индексов (прежде всего Bing) — без топ-20 в ответы не попасть; GEO не заменяет обычное SEO.
- Первый экран / первые ~30% контента решают: прямой ответ и ключевые факты — вверху страницы, плотными списками/таблицами.
- ИИ-агенты не ждут медленный сервер (обрыв → 499 в nginx, в Метрике не видно) и не исполняют JS — статика Astro наш плюс, скорость ответа держим.
- Периодически проверять, что блок-лист скраперов не режет GPTBot/ClaudeBot/PerplexityBot/bingbot.

---

## Правила качества

### ❌ ЗАПРЕЩЕНО
- Эмодзи в UI — только Bootstrap Icons `<i class="bi bi-*">`
- **Banned words:** единиц, баллов, leverage, seamless, robust, delve, landscape (метафора), moreover, furthermore, pivotal, utilize
- Хардкодить устаревшие цифры вычета ("до 5 200 ₽", "до 5 434 ₽") — всегда "от 2 800 до 6 200 ₽ в зависимости от смены" (актуальные суммы — `_notes/Библиотека знаний/Налоговый вычет — правила и данные.md`)
- `git push origin dev` без `MASTER_AGENT=1`
- Писать "сын" в цитатах Дарьи — у неё **дочь**

### ✅ ВСЕГДА
- "2026" в H1 сезонных страниц
- FAQ Schema ≥ 4 вопроса, ≥ 1 с годом
- title ≤60 символов, description ≤140 символов
- В новых section: слово "дети/ребёнок" — не более 2 раз на секцию, чередовать: "ребята", "школьники", "подростки"
- Иконки — только из `src/data/icons-manifest.json` (74 штуки)
- Семантический коммит: `perf(seo):`, `feat(seo):`, `fix(seo):`
- GEO: первый абзац ≥1 секции — прямой цитируемый ответ; FAQ покрывает смежные под-вопросы (см. раздел «GEO»)
- Черновик из `seo-cheap-draft.mjs` (если использовался) — ВСЕГДА проверен глазами перед записью в файл, никогда не применяется напрямую

---

## SEO-дашборд: критерии 100% готовности

### БД
| Таблица | Критерий | Как проверить |
|---|---|---|
| seo_pages | 140+ строк, h1≠'' у 90%+, word_count>0 у 90%+ контентных | `SELECT COUNT(*), ROUND(100*SUM(CASE WHEN h1!='' THEN 1 ELSE 0 END)/COUNT(*),1) FROM seo_pages` |
| seo_positions | 900+ уникальных ключей, накапливается ≥1 дата/день | `SELECT COUNT(DISTINCT keyword), COUNT(DISTINCT date) FROM seo_positions` |
| seo_queries | url != '' у 80%+ | `SELECT ROUND(100*SUM(CASE WHEN url!='' THEN 1 ELSE 0 END)/COUNT(*),1) FROM seo_queries` |

### Дашборд (https://dev.aidacamp.ru/seo/)
- **Обзор:** ETL health + алерты каннибализации + snippet-проблемы + топ падений/ростов
- **Страницы:** URL/H1/title len/desc len/слов/трафик/ключей/лучшая позиция
- **Ключевые слова:** 900+ строк, keyword/URL/поз/объём/δ, Quick Wins не пуст
- **Каннибализация:** по keyword и по H1
- **Кластеры:** прогресс-бар, таблица статусов

---

## Известные проблемы и решения

| Проблема | Причина | Решение |
|---|---|---|
| `word_count = 0` у /shifts/* и /docs/* | Динамический контент + PDF | Удалить PDF из seo_pages; /shifts/* исключить из метрики |
| Все ключи landingAt='/' | Каннибализация: homepage перехватывает трафик | Усилить dedicated page: H1 с ключом, FAQ schema, больше контента |
| История позиций <30 дат | Topvisor запускает проверки не каждый день изначально | Накапливается по мере ручных/иных запусков Topvisor-проверок |
| Merge conflict в worktree | Worktree отстал от dev | Не мёрджить PR — копировать файлы напрямую и коммитить с MASTER_AGENT=1 |
| Pre-commit hook отклоняет коммит | Не семантический prefix | Использовать `perf(seo):`, `feat(seo):`, `fix(seo):` |

---

## Финальный отчёт (когда todo = 0)
```
## Грайндер завершён

Кластеров обработано: 24/24
Оптимизировано страниц: N
Создано новых страниц: N
Суммарный охват: ~XXX K объёма ключей

Следующие шаги:
1. Яндекс.Вебмастер → переобход изменённых URL
2. Через 2 недели: проверить δ позиций в Topvisor
3. Кластер 'other' (400 ключей, /) → отдельный аудит главной страницы
4. Алерт в Telegram при падении ETL — не реализован
```
