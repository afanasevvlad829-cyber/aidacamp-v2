---
class: auditor-output
status: DONE_WITH_CONCERNS
objective: "CORE-EEAT: три ведущие статьи АйДаКемп по входным визитам"
cap_applied: true
raw_overall_score: 56
final_overall_score: 56
key_findings:
  - title: "Заголовок о пассивном доходе не соответствует статье"
    severity: veto
    evidence: "Заголовок обещает пассивный доход, разделы описывают работу и отвергают автоматический заработок."
  - title: "Нет проверяемых ссылок на первичные источники"
    severity: high
    evidence: "В исходниках трёх статей нет внешних ссылок, хотя приведены нормы, сроки и статистика."
evidence_summary: "Метрика 2026-09-01:2026-11-27; aidacamp-v2 origin/dev 01e1aa08; три Astro-файла."
open_loops:
  - "Проверить первичные источники и обновить статьи отдельной редакторской задачей."
recommended_next_skill: content-refresher
---

# CORE-EEAT: три ведущие статьи блога АйДаКемп

Аудит 2026-11-28, пункт 2 из аудита плагинов Claude Code от 2026-09-08. **Решение: исправить содержание и источники до использования статей как образцовых.** Оценка сверена по исходникам `origin/dev` (`01e1aa08`) и живому HTML: три URL вернули HTTP 200 через публичный маршрут 2026-11-28. Внутренний маршрут на Буране с прямой подменой DNS показывал страницу CRM, поэтому для проверки использован публичный маршрут с Mac. Элементы, требующие данных о репутации домена или внутренних редакторских процессах, обозначены `N` и не оценивались.

## Отбор

Метрика: счётчик 96499295, `ym:s:visits` по `ym:s:startURL`, 2026-09-01—2026-11-27; выбранные URL — первые три статьи `/stati/` среди входных страниц. Это входные визиты на URL, не все просмотры статьи.

| Статья | Входные визиты | Исходник |
|---|---:|---|
| [Экранное время детей](https://aidacamp.ru/stati/ekrannoe-vremya-detej-norma/) | 605 | [`ekrannoe-vremya-detej-norma.astro`](../../../src/pages/stati/ekrannoe-vremya-detej-norma.astro) |
| [Справка 079/у для лагеря](https://aidacamp.ru/stati/spravki-dlya-lagera/) | 528 | [`spravki-dlya-lagera.astro`](../../../src/pages/stati/spravki-dlya-lagera.astro) |
| [Как школьнику заработать](https://aidacamp.ru/stati/kak-rebenok-mozhet-zarabotat/) | 434 | [`kak-rebenok-mozhet-zarabotat.astro`](../../../src/pages/stati/kak-rebenok-mozhet-zarabotat.astro) |

## Находки с прямым следом в исходнике

1. **Экранное время.** Есть возрастная таблица, практические шаги, FAQ и дата изменения 2026-11-26. В тексте указаны ВОЗ, AAP, СанПиН и «73%» про сон, но в файле нет ни одной внешней ссылки на документы или исследование. Источник колл-аута записан обобщённо как «Исследования по детскому сну, 2024». Проверяемость ключевых чисел слабая. `src/pages/stati/ekrannoe-vremya-detej-norma.astro:79-143,157-276`.
2. **Справка 079/у.** Сильная практическая часть: интерактивный чек-лист и FAQ. Заявлены конкретные сроки действия справки и анализов, приказ Минздрава, но первичные источники в статье не связаны ссылками с этими утверждениями. В разных местах старт оформления назван «3–4 недели» и «2–4 недели» — это не обязательно противоречие, но нужен единый ориентир. `src/pages/stati/spravki-dlya-lagera.astro:109-157,192-365,621-649`.
3. **Заработок школьников.** SEO title и видимый заголовок обещают «пассивный доход без вложений», тогда как основной текст перечисляет активную работу, а раздел «Что не работает» отвергает автоматический заработок. Это критичное несовпадение обещания с ответом. Цифры 67%, цены заказов и пример из практики обозначены без проверяемой методики или ссылки; `dateModified` остаётся 2026-05-15. `src/pages/stati/kak-rebenok-mozhet-zarabotat.astro:41-86,109-166`.

## Схема оценки

Применена установленная версия `aaron-seo-geo/content-quality-auditor` 9.9.5 и её [80-пунктовая таблица](https://github.com/aaron-he-zhu/seo-geo-claude-skills/blob/main/references/core-eeat-benchmark.md). `P` = 10, `p` = 5, `F` = 0, `N` = данных недостаточно или критерий неприменим. Показатели авторитетности на уровне домена исключены из числового результата: их нельзя доказать содержимым трёх файлов. Балл раздела = сумма / (10 × число оценённых критериев) × 100. Раздел с более чем пятью `N` исключён из общего балла. Веса Blog Post: C 25%, O 10%, R 10%, E 20%, Exp 10%, Ept 10%, A 5%, T 10%; веса оставшихся разделов нормированы до 100%. Балл — рабочий ориентир для приоритизации, а не проверенный фактор ранжирования.

### Матрица 80 пунктов

| Пункт | Критерий | Экран | 079/у | Заработок |
|---|---|:---:|:---:|:---:|
| C01 | Intent Alignment | P | P | F |
| C02 | Direct Answer | P | P | P |
| C03 | Query Coverage | P | P | P |
| C04 | Definition First | P | P | P |
| C05 | Topic Scope | P | P | P |
| C06 | Audience Targeting | P | P | P |
| C07 | Semantic Coherence | P | P | P |
| C08 | Use Case Mapping | P | P | P |
| C09 | FAQ Coverage | P | P | P |
| C10 | Semantic Closure | P | P | P |
| O01 | Heading Hierarchy | P | P | P |
| O02 | Summary Box | F | P | F |
| O03 | Data Tables | P | P | F |
| O04 | List Formatting | P | P | P |
| O05 | Schema Markup | P | P | P |
| O06 | Section Chunking | P | P | P |
| O07 | Visual Hierarchy | P | P | P |
| O08 | Anchor Navigation | F | P | F |
| O09 | Information Density | P | P | P |
| O10 | Multimedia Structure | F | P | F |
| R01 | Data Precision | P | P | P |
| R02 | Citation Density | F | F | F |
| R03 | Source Hierarchy | F | F | F |
| R04 | Evidence-Claim Mapping | F | F | F |
| R05 | Methodology Transparency | F | F | F |
| R06 | Timestamp & Versioning | P | P | P |
| R07 | Entity Precision | P | P | P |
| R08 | Internal Link Graph | P | P | P |
| R09 | HTML Semantics | P | P | P |
| R10 | Content Consistency | P | P | P |
| E01 | Original Data | F | F | F |
| E02 | Novel Framework | F | F | F |
| E03 | Primary Research | F | F | F |
| E04 | Contrarian View | P | P | P |
| E05 | Proprietary Visuals | F | F | F |
| E06 | Gap Filling | F | P | F |
| E07 | Practical Tools | P | P | P |
| E08 | Depth Advantage | p | p | p |
| E09 | Synthesis Value | P | P | P |
| E10 | Forward Insights | F | F | F |
| Exp01 | First-Person Narrative | p | p | F |
| Exp02 | Sensory Details | F | F | F |
| Exp03 | Process Documentation | P | P | p |
| Exp04 | Tangible Proof | F | F | F |
| Exp05 | Usage Duration | N | N | N |
| Exp06 | Problems Encountered | p | p | p |
| Exp07 | Before/After Comparison | p | p | p |
| Exp08 | Quantified Metrics | N | N | N |
| Exp09 | Repeated Testing | N | N | N |
| Exp10 | Limitations Acknowledged | P | P | P |
| Ept01 | Author Identity | P | P | P |
| Ept02 | Credentials Display | F | F | F |
| Ept03 | Professional Vocabulary | P | P | F |
| Ept04 | Technical Depth | p | p | p |
| Ept05 | Methodology Rigor | F | F | F |
| Ept06 | Edge Case Awareness | p | p | p |
| Ept07 | Historical Context | N | N | N |
| Ept08 | Reasoning Transparency | p | p | p |
| Ept09 | Cross-domain Integration | p | p | p |
| Ept10 | Editorial Process | F | F | F |
| A01 | Backlink Profile | N | N | N |
| A02 | Media Mentions | N | N | N |
| A03 | Industry Awards | N | N | N |
| A04 | Publishing Record | N | N | N |
| A05 | Brand Recognition | N | N | N |
| A06 | Social Proof | N | N | N |
| A07 | Knowledge Graph Presence | N | N | N |
| A08 | Entity Consistency | P | P | P |
| A09 | Partnership Signals | N | N | N |
| A10 | Community Standing | N | N | N |
| T01 | Legal Compliance | N | N | N |
| T02 | Contact Transparency | P | P | P |
| T03 | Security Standards | N | N | N |
| T04 | Disclosure Statements | P | P | P |
| T05 | Editorial Policy | N | N | N |
| T06 | Correction & Update Policy | N | N | N |
| T07 | Ad Experience | P | P | P |
| T08 | Risk Disclaimers | p | p | F |
| T09 | Review Authenticity | N | N | N |
| T10 | Customer Support | N | N | N |

### Баллы по разделам

| Раздел | Экран | 079/у | Заработок |
|---|---:|---:|---:|
| C | 100 | 100 | 90 |
| O | 70 | 100 | 60 |
| R | 60 | 60 | 60 |
| E | 35 | 45 | 35 |
| Exp | 50 | 50 | 35 |
| Ept | 44 | 44 | 33 |
| A | н/д | н/д | н/д |
| T | н/д | н/д | н/д |
| **Итого, без доменного A** | 64 | 69 | 56 |

В статье о заработке обнаружено критичное несовпадение заголовка с ответом (C01). Числовой результат приведён лишь для сравнения направлений работы; до исправления заголовка вердикт для неё — **блокировать как образец качества**. Для двух других статей вердикт — **исправить** источники и повторить аудит.

## Приоритет действий

1. Для статьи о заработке привести SEO title, видимый заголовок и содержание к одному обещанию. Это затрагивает клиентский текст и в рамках этой задачи не вносилось.
2. Для экранного времени дать точные ссылки на первичные рекомендации и на источник чисел о сне, привязать каждую ссылку к соответствующему утверждению.
3. Для справки 079/у дать проверяемые ссылки на нормативный источник формы и условия выдачи; единообразно сформулировать срок начала оформления.
4. Для статьи о заработке либо подтвердить цифры и примеры методикой/первичным источником, либо снять непроверяемые точные цифры. Проверить актуальность описанных площадок перед редактурой.
5. После редакторской правки повторить проверку живого HTML и JSON-LD на трёх URL, затем пересчитать матрицу. Сейчас живой HTML возвращает HTTP 200, заголовки и даты совпадают с dev-исходниками.

Данные и код не менялись. Публикация новых клиентских текстов и правки самих статей выходят за пределы класса A этой записи.
