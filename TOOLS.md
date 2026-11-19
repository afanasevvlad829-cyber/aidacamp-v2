# TOOLS — каталог инструментов АйДаКемп
**Канон на сервере:** `/opt/aidacamp-tools/TOOLS.md`  
**Последнее обновление:** 2026-09-21 (сверка по ТЗ v2 «Аудит и оркестратор-арбитр» — актуализирован раздел инструментов после слияния read_file/write_file/list_directory/create_directory → `files`)

> Этот файл читается каждым агентом при старте.  
> **Принцип:** все данные берутся из API напрямую — не из локальной БД.  
> ETL упразднён. Исторические данные запрашиваются через API с нужными датами.
>
> **Актуальность реестра тулов держится автоматически:** `~/MCP/scripts/mcp-drift-check.sh` гоняется ежедневно 08:00 launchd-агентом `ru.aidacamp.mcp-drift-check` (мак, алерт в Штаб при расхождении прод/репозиторий). Сам список тулов и их назначение в этом файле — правь вручную при добавлении/удалении тула, drift-check ловит только код-дрифт, не устаревшую документацию.

---

## 🧠 БАЗА ЗНАНИЙ — когда и как использовать

**RAG-хранилище:** PostgreSQL таблица `knowledge_chunks` на сервере.  
**Доступ через MCP:** `run(service="kb", action="search", params={query, mode, limit})`  
**Короткий alias** (в глобальном CLAUDE.md): `kb_search(query, mode="hybrid")`

### Когда вызывать ПЕРВЫМ делом

| Тип задачи | Действие |
|---|---|
| Написать текст / объявление / пост | `kb_search` за позиционированием и tone of voice |
| SEO-задача (стратегия, контент, аудит) | `kb_search` за экспертизой и правилами |
| Реклама Директ / VK | `kb_search` за историей стратегий и ограничениями |
| "Что мы решили по X?" / "Как мы делаем Y?" | `kb_search` |
| Живые данные (позиции, статистика, лиды) | **напрямую в API** — kb_search не нужен |
| Код / файлы сайта | **Read/Grep** — kb_search не нужен |

### Что хранится

| source-префикс | Содержимое |
|---|---|
| `notes:*` | `_notes/**/*.md` — вся экспертиза, стратегии, регламенты (2475 чанков) |
| `claude_session:*` | Диалоги из сессий Claude Code — решения, инсайты |
| `https://aidacamp.ru*` | Страницы сайта (контент, структура) |

### Примеры запросов

```python
# Тон голоса и позиционирование
kb_search("tone of voice Дарья подруга мама")

# SEO-правила для Яндекса
kb_search("факторы ранжирования Яндекс 2026 поведенческие")

# История решений по рекламе
kb_search("стратегия VK кампания результат")

# Портрет клиента
kb_search("портрет клиента мама страхи мотивация")
```

### Режимы поиска
- `hybrid` — по смыслу + по ключевым словам (рекомендуется)
- `semantic` — только векторный поиск
- `fulltext` — только текстовый

### Автообновление
`~/MCP/notes_indexer.py` — запускать при изменении `_notes/`, или через LaunchAgent ежедневно.

---

---

## 📣 ПУБЛИКАТОР — единая точка для всех публикаций

**Любая задача про публикации (Дзен, VK, FB/IG, LinkedIn, YouTube, контент-план,
тайминги, статусы) начинается здесь:**

```bash
~/MCP/social-poster/publisher/pub status   # сводка по всем каналам
~/MCP/social-poster/publisher/pub help     # все команды
```

Карта методов, тайминги и грабли: `~/MCP/social-poster/publisher/README.md`.
Источник правды по статусам — Postgres `aidacamp` (content_items/publications).
Не изобретать новые способы постинга, не прочитав этот README.

---

## 🔐 КАК ПОЛУЧАТЬ ТОКЕНЫ

### На сервере (скрипты через SSH)
Все токены лежат в `/opt/aidacamp-tools/etl/.env`.  
Скрипты читают их автоматически — агент ничего не спрашивает у пользователя.

```bash
# В bash-скрипте:
set -a && source /opt/aidacamp-tools/etl/.env && set +a && python3 script.py

# В python:
with open("/opt/aidacamp-tools/etl/.env") as f:
    for line in f:
        if line.strip() and not line.startswith("#") and "=" in line:
            k, v = line.strip().split("=", 1)
            os.environ.setdefault(k, v)
```

### Локально (Claude на маке)
Токены хранятся в **secretctl**. Агент вызывает `secret_run` — токен инжектится в команду, агент его не видит.

```
secretctl run -k <ИМЯ_СЕКРЕТА> -- <команда>
```

---

## 📋 ТАБЛИЦА ВСЕХ СЕКРЕТОВ

| Секрет в secretctl | Env var на сервере | Что это |
|---|---|---|
| `Yandex` | `DIRECT_TOKEN` | Яндекс.Директ API (+ Метрика read) |
| `Metrika` | `METRIKA_TOKEN` | Яндекс.Метрика (read) |
| `merika_write` | `METRIKA_WRITE_TOKEN` | Яндекс.Метрика (запись сегментов) |
| `WebMaster` | `WEBMASTER_TOKEN` | Яндекс.Вебмастер |
| `Wordstat` | `WORDSTAT_TOKEN` | Яндекс.Wordstat |
| `Yandex_disk` | `YADISK_TOKEN` | Яндекс.Диск (9 200+ фото) |
| `VK-business` | `VK_TOKEN` / `VK_ACCOUNT_ID` | VK Реклама (бизнес-кабинет) |
| `VK-Pers` | `VK_PERS_TOKEN` | VK личный токен |
| `Google-Youtube` | `GSC_CREDENTIALS_PATH` | Google Search Console / YouTube |
| `google_maps` | `GOOGLE_MAPS_KEY` | Google Maps API |
| `clarity` | `CLARITY_TOKEN` | Microsoft Clarity |
| `PageSpeed` | `PAGESPEED_KEY` | Google PageSpeed Insights |
| `OpenRouter` | `OPENROUTER_KEY` | OpenRouter (Claude, GPT, Llama и др.) |
| `ANTHROPIC_API_KEY` | `ANTHROPIC_API_KEY` | Anthropic Claude напрямую |
| `OPENAI_API_KEY` | `OPENAI_API_KEY` | OpenAI |
| `OPENAI_BASE_URL` | `OPENAI_BASE_URL` | OpenAI-совместимый прокси |
| `Gemini` | `GEMINI_API_KEY` | Google Gemini Vision |
| `Groq` | `GROQ_API_KEY` | Groq (быстрый Llama inference) |
| `deepinfra` | `DEEPINFRA_TOKEN` | DeepInfra (embedding, LLM) |
| `voyageai` | `VOYAGE_API_KEY` | VoyageAI (embeddings) |
| `Telegram-Token` | `TELEGRAM_BOT_TOKEN` / `TG_BOT_TOKEN` | Telegram Bot API |
| `Alfacrm` | `ALFACRM_API_KEY` / `ALFACRM_HOST` | АльфаCRM |
| `green-api-tg` | `GREEN_API_TG_*` | Green API (Telegram через WA-gateway) |
| `dataforseo` | `DATAFORSEO_LOGIN` / `DATAFORSEO_KEY` | DataForSEO (SEO данные) |
| `kinescope` | `KINESCOPE_TOKEN` | Kinescope (видеохостинг) |
| `N8n` | — | n8n (запущен на :5678) |
| `SSH-PROD` | — | SSH ключ продакшн сервера 159.194.223.55 (⚠ Beget, выведен — актуальный хост уточнить) |
| `SSH-DEV` | — | SSH ключ dev сервера (⚠ то же — уточнить) |
| `aidacamp-ask` | — | Внутренний Q&A инструмент |
| `disk_open_router` | — | Яндекс.Диск через OpenRouter |

---

## 🌐 APIs — КАК ВЫЗЫВАТЬ

---

### Яндекс.Директ
**Токен:** `DIRECT_TOKEN`, логин: `DIRECT_LOGIN=kv145`  
**Документация:** https://yandex.ru/dev/direct/doc/ref-v5/  
**Базовый URL:** `https://api.direct.yandex.com/json/v5/`  
**MCP:** `mcp__aidacamp-tools__direct_*` (25 инструментов)

#### Базовая функция
```python
import urllib.request, json, os

def direct_api(method, action="get", params={}):
    body = json.dumps({"method": action, "params": params}).encode()
    req = urllib.request.Request(
        f"https://api.direct.yandex.com/json/v5/{method}",
        data=body,
        headers={
            "Authorization": f"Bearer {os.environ['DIRECT_TOKEN']}",
            "Client-Login": os.environ.get("DIRECT_LOGIN", "kv145"),
            "Content-Type": "application/json; charset=utf-8",
        }
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())
```

#### Кампании (campaigns)
```python
# Читать (все, с пагинацией)
def get_campaigns(state_filter="ON"):
    all_camps, offset = [], 0
    while True:
        resp = direct_api("campaigns", params={
            "SelectionCriteria": {},
            "FieldNames": ["Id","Name","Status","State","DailyBudget","Type","Statistics"],
            "Page": {"Limit": 100, "Offset": offset}
        })
        batch = resp.get("result", {}).get("Campaigns", [])
        all_camps.extend(batch)
        if len(batch) < 100: break
        offset += 100
    return [c for c in all_camps if not state_filter or c.get("State") == state_filter]

# Создать кампанию
direct_api("campaigns", "add", {"Campaigns": [{
    "Name": "Новая кампания",
    "StartDate": "2026-05-01",
    "ClientInfo": "АйДаКемп",
    "TextCampaign": {
        "BiddingStrategy": {
            "Search": {"BiddingStrategyType": "AVERAGE_CPC", "AverageCpc": {"AverageCpc": 50000000}},
            "Network": {"BiddingStrategyType": "SERVING_OFF"},
        }
    }
}]})

# Приостановить / возобновить кампании
direct_api("campaigns", "suspend", {"SelectionCriteria": {"Ids": [123456]}})
direct_api("campaigns", "resume",  {"SelectionCriteria": {"Ids": [123456]}})

# Архивировать / разархивировать
direct_api("campaigns", "archive",   {"SelectionCriteria": {"Ids": [123456]}})
direct_api("campaigns", "unarchive", {"SelectionCriteria": {"Ids": [123456]}})

# Удалить
direct_api("campaigns", "delete", {"SelectionCriteria": {"Ids": [123456]}})
```

#### Группы объявлений (adgroups)
```python
# Читать группы кампании
resp = direct_api("adgroups", params={
    "SelectionCriteria": {"CampaignIds": [123456]},
    "FieldNames": ["Id","Name","CampaignId","Status","RegionIds","NegativeKeywords"],
})
groups = resp["result"]["AdGroups"]

# Создать группу
direct_api("adgroups", "add", {"AdGroups": [{
    "Name": "Группа лагерь Москва",
    "CampaignId": 123456,
    "RegionIds": [213],  # 213 = Москва
    "NegativeKeywords": ["бесплатно", "скачать"],
}]})

# Изменить (update)
direct_api("adgroups", "update", {"AdGroups": [{"Id": 789, "Name": "Новое имя"}]})
```

#### Объявления (ads)
```python
# Читать объявления
resp = direct_api("ads", params={
    "SelectionCriteria": {"CampaignIds": [123456]},
    "FieldNames": ["Id","AdGroupId","Status","State"],
    "TextAdFieldNames": ["Title","Title2","Text","Href","DisplayUrlPath"],
})
ads = resp["result"]["Ads"]

# Создать текстовое объявление
direct_api("ads", "add", {"Ads": [{
    "AdGroupId": 789,
    "TextAd": {
        "Title": "Лагерь АйДаКемп 2026",
        "Title2": "IT-лагерь для детей",
        "Text": "Программирование, робототехника, игровой дизайн. Запись открыта!",
        "Href": "https://aidacamp.ru",
        "DisplayUrlPath": "aidacamp.ru/лагерь",
    }
}]})

# Остановить / запустить объявления
direct_api("ads", "suspend", {"SelectionCriteria": {"Ids": [101, 102]}})
direct_api("ads", "resume",  {"SelectionCriteria": {"Ids": [101, 102]}})
```

#### Ключевые слова (keywords)
```python
# Читать ключи группы
resp = direct_api("keywords", params={
    "SelectionCriteria": {"AdGroupIds": [789]},
    "FieldNames": ["Id","Keyword","Status","Bid","ContextBid","AdGroupId","CampaignId"],
})

# Добавить ключи
direct_api("keywords", "add", {"Keywords": [
    {"AdGroupId": 789, "Keyword": "детский лагерь программирование", "Bid": 50000000},
    {"AdGroupId": 789, "Keyword": "it лагерь москва лето"},
]})

# Изменить ставки
direct_api("keywords", "update", {"Keywords": [
    {"Id": 555, "Bid": 70000000}  # 70₽ (в микрорублях × 1_000_000)
]})

# Удалить ключи
direct_api("keywords", "delete", {"SelectionCriteria": {"Ids": [555, 556]}})
```

#### Минус-фразы и исключения
```python
# Общие списки минус-фраз (shared sets)
resp = direct_api("negativekeywordsharedsets", params={
    "SelectionCriteria": {},
    "FieldNames": ["Id","Name","NegativeKeywords"],
})
sets = resp["result"]["NegativeKeywordSharedSets"]

# Добавить минус в shared set
direct_api("negativekeywordsharedsets", "update", {"NegativeKeywordSharedSets": [{
    "Id": sets[0]["Id"],
    "NegativeKeywords": sets[0]["NegativeKeywords"] + ["новая минус фраза"],
}]})

# Исключённые площадки РСЯ — API-МЕТОДА НЕТ (проверено 06.07.2026)
# v5 REST (json/v5/excludedsites и варианты имени) → HTTP 404
# v4 Live (method: ExcludedSites) → {"error_code":55,"error_str":"Метод не существует"}
# Запрещённые площадки добавляются ТОЛЬКО вручную в интерфейсе Директа:
# Кампания → Настройки → «Запрещённые площадки и внешние сети» (лимит 1000 доменов)
```

#### Reports API — статистика
```python
# Расходы и клики за период (ACCOUNT_PERFORMANCE_REPORT = весь аккаунт)
def get_spend(date_from, date_to, report_type="ACCOUNT_PERFORMANCE_REPORT"):
    body = json.dumps({"params": {
        "SelectionCriteria": {"DateFrom": date_from, "DateTo": date_to},
        "FieldNames": ["CampaignName","Impressions","Clicks","Cost","Ctr","AvgCpc"],
        "ReportName": f"report_{date_from}",
        "ReportType": report_type,  # CAMPAIGN_PERFORMANCE_REPORT / SEARCH_QUERY_PERFORMANCE_REPORT
        "DateRangeType": "CUSTOM_DATE",
        "Format": "TSV",
        "IncludeVAT": "NO",
        "IncludeDiscount": "NO",
    }}).encode()
    req = urllib.request.Request(
        "https://api.direct.yandex.com/json/v5/reports",
        data=body,
        headers={
            "Authorization": f"Bearer {os.environ['DIRECT_TOKEN']}",
            "Client-Login": os.environ.get("DIRECT_LOGIN", "kv145"),
            "Content-Type": "application/json",
            "processingMode": "auto",     # auto | offline | online
            "skipReportHeader": "true",
            "skipColumnHeader": "false",
            "skipReportSummary": "true",
        }
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        lines = r.read().decode("utf-8").strip().split("\n")
    # lines[0] = заголовок, lines[1:] = данные, Cost в микрорублях (÷1_000_000)
    return lines

# Типы отчётов:
# ACCOUNT_PERFORMANCE_REPORT         — весь аккаунт
# CAMPAIGN_PERFORMANCE_REPORT        — по кампаниям
# ADGROUP_PERFORMANCE_REPORT         — по группам
# AD_PERFORMANCE_REPORT              — по объявлениям
# KEYWORD_PERFORMANCE_REPORT         — по ключам
# SEARCH_QUERY_PERFORMANCE_REPORT    — поисковые запросы
# PLACEMENT_PERFORMANCE_REPORT       — площадки РСЯ (URL/app)

# Поля (FieldNames) — полный список:
# CampaignId, CampaignName, AdGroupId, AdGroupName, AdId
# Impressions, Clicks, Cost (микрорубли), Ctr, AvgCpc
# BounceRate, AvgPageviews, AvgEffectiveBid
# Date, Week, Month, Quarter, Year
# Device (DESKTOP/MOBILE/TABLET), LocationOfPresenceName, Gender, Age
# Query (для SEARCH_QUERY), Placement (для PLACEMENT)
```

#### Ставки и стратегии
```python
# Установить ставки для ключей
direct_api("bids", "set", {"Bids": [
    {"KeywordId": 555, "Bid": 50000000, "ContextBid": 30000000}
]})

# Модификаторы ставок (устройства, регионы, пол/возраст)
direct_api("bidmodifiers", "add", {"BidModifiers": [{
    "CampaignId": 123456,
    "MobileAdjustment": {"BidModifier": 80},  # -20% для мобильных
}]})
```

---

### Яндекс.Метрика
**Токен:** `METRIKA_TOKEN`, счётчик: `METRIKA_COUNTER=96499295`  
**Документация:** https://yandex.ru/dev/metrika/doc/api2/  
**MCP:** `mcp__aidacamp-tools__metrika_*`

> ⚠️ **Важно:** `ym:s:reaches` с dimension `ym:s:goalName` возвращает HTTP 400.  
> Правильно: сначала получить ID цели, затем использовать `ym:s:goal{ID}reaches`.

#### Базовая функция
```python
import urllib.request, urllib.parse, json, os

COUNTER = os.environ.get("METRIKA_COUNTER", "96499295")
TOKEN   = os.environ["METRIKA_TOKEN"]

def metrika(dimensions, metrics, date1, date2, filters="", limit=1000):
    p = {"ids": COUNTER, "metrics": ",".join(metrics), "date1": date1, "date2": date2, "limit": limit}
    if dimensions: p["dimensions"] = ",".join(dimensions)
    if filters:    p["filters"] = filters
    req = urllib.request.Request(
        f"https://api-metrika.yandex.net/stat/v1/data?{urllib.parse.urlencode(p)}",
        headers={"Authorization": f"OAuth {TOKEN}"}
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())
```

#### Список целей (обязательно перед запросом конверсий)
```python
# GET /management/v1/counter/{counterId}/goals
req = urllib.request.Request(
    f"https://api-metrika.yandex.net/management/v1/counter/{COUNTER}/goals",
    headers={"Authorization": f"OAuth {TOKEN}"}
)
with urllib.request.urlopen(req, timeout=20) as r:
    goals = json.loads(r.read())["goals"]
# goals = [{"id": 541048197, "name": "Отправка заявки-new", "type": "action"}, ...]
LEAD_GOAL_ID = 541048197  # хардкод для счётчика 96499295
```

#### Статистика — ключевые запросы
```python
# 1. Заявки (конверсии) за период
data = metrika([], [f"ym:s:goal{LEAD_GOAL_ID}reaches"], "2026-04-16", "2026-04-22")
leads = int(data["totals"][0])

# 2. Визиты по UTM-источнику
data = metrika(
    ["ym:s:UTMSource"], ["ym:s:visits","ym:s:users","ym:s:bounceRate","ym:s:avgVisitDurationSeconds"],
    "2026-04-22", "2026-04-22"
)
# data["data"] = [{"dimensions": [{"name": "yandex"}], "metrics": [301.0, 245.0, 42.1, 89.0]}, ...]

# 3. Трафик по устройствам
data = metrika(["ym:s:deviceCategory"], ["ym:s:visits","ym:s:bounceRate"], "2026-04-22", "2026-04-22")

# 4. Поисковые фразы (ТОП-20 по визитам)
data = metrika(["ym:s:searchPhrase"], ["ym:s:visits"], "2026-04-16", "2026-04-22", limit=20)

# 5. Страницы входа
data = metrika(["ym:s:startURL"], ["ym:s:visits","ym:s:bounceRate"], "2026-04-22", "2026-04-22", limit=20)

# 6. География (регионы)
data = metrika(["ym:s:regionName"], ["ym:s:visits"], "2026-04-16", "2026-04-22", limit=15)

# 7. Несколько целей за неделю (одним запросом)
goal_ids = [541048197, 541048270, 541048649]  # заявка, возраст, telegram
metrics_str = ",".join(f"ym:s:goal{gid}reaches" for gid in goal_ids)
data = metrika([], [metrics_str], "2026-04-16", "2026-04-22")
# data["totals"] = [5.0, 12.0, 3.0]

# 8. Когортный анализ — возвращаемость
data = metrika(["ym:s:visitNumberInSession"], ["ym:s:visits"], "2026-04-01", "2026-04-22")

# 9. Офлайн-конверсии (загрузка данных о звонках/оплатах)
# POST /management/v1/counter/{id}/offline_conversions/upload
```

#### Ключевые метрики (справочник)
```
Трафик:
  ym:s:visits                       — визиты
  ym:s:users                        — уники
  ym:s:newUsers                     — новые
  ym:s:bounceRate                   — отказы %
  ym:s:avgVisitDurationSeconds      — время на сайте (сек)
  ym:s:pageDepth                    — глубина просмотра

Конверсии:
  ym:s:goal{ID}reaches              — достижения цели (ПРАВИЛЬНЫЙ способ)
  ym:s:goal{ID}conversionRate       — конверсия цели %

Реклама:
  ym:s:adNetworkType                — тип сети (SEARCH/AD)
  ym:s:directClickOrder             — кампания

Ключевые dimensions:
  ym:s:UTMSource / UTMMedium / UTMCampaign / UTMContent / UTMTerm
  ym:s:searchPhrase                 — поисковый запрос
  ym:s:startURL / exitURL           — страница входа/выхода
  ym:s:regionName                   — регион
  ym:s:deviceCategory               — DESKTOP / MOBILE / TABLET
  ym:s:gender                       — MALE / FEMALE
  ym:s:ageGroup                     — 18-24 / 25-34 / 35-44 / 45+
  ym:s:goalName                     — имя цели (только для display, НЕ для метрик reaches!)
```

---

### VK Реклама
**Токен:** `VK_TOKEN`, аккаунт: `VK_ACCOUNT_ID`  
**Документация:** https://dev.vk.com/ru/reference/ads  
**MCP:** `mcp__aidacamp-tools__vk_*` (27 инструментов)

#### Базовая функция
```python
import urllib.request, urllib.parse, json, os

def vk_ads(method, **params):
    params.update({
        "access_token": os.environ["VK_TOKEN"],
        "account_id":   os.environ["VK_ACCOUNT_ID"],
        "v": "5.131",
    })
    with urllib.request.urlopen(
        f"https://api.vk.com/method/ads.{method}?" + urllib.parse.urlencode(params), timeout=20
    ) as r:
        resp = json.loads(r.read())
    if "error" in resp:
        raise RuntimeError(f"VK error {resp['error']['error_code']}: {resp['error']['error_msg']}")
    return resp.get("response")
```

#### Структура: аккаунт → кампании → группы → объявления
```python
# Кампании
campaigns = vk_ads("getCampaigns", include_deleted=0)
# [{"id":123, "name":"...", "status":1, "day_limit":"1000", "all_limit":"0"}, ...]

# Создать кампанию
new_camp = vk_ads("createCampaigns", data=json.dumps([{
    "name": "Лагерь 2026 — поиск",
    "type": "normal",
    "day_limit": 1500,
    "all_limit": 0,
    "status": 1,  # 1=активна, 0=остановлена
}]))

# Изменить кампанию
vk_ads("updateCampaigns", data=json.dumps([{"id": 123, "status": 0}]))  # остановить

# Группы объявлений
groups = vk_ads("getAds", campaign_ids=json.dumps([123]))

# Создать объявление (формат: promoted_posts / carousel / text / html5)
new_ad = vk_ads("createAds", data=json.dumps([{
    "campaign_id": 123,
    "ad_format": 9,          # 9=promoted post
    "cost_type": 1,          # 1=CPM, 0=CPC
    "cpm": 150,              # ставка в копейках (150 = 1.50₽)
    "impressions_limit": 1,
    "link_url": "https://aidacamp.ru",
    "name": "Лагерь_промо_апрель",
    "approved": 0,
}]))
```

#### Статистика
```python
# Статистика аккаунта за день
stats = vk_ads("getStatistics",
    ids_type="account", ids=os.environ["VK_ACCOUNT_ID"],
    period="day", date_from="2026-04-22", date_to="2026-04-22"
)
# stats[0]["stats"][0] = {"day":"2026-04-22", "spent":"234.50", "clicks":45, "impressions":8200, "reach":6100}

# Статистика по кампаниям
stats = vk_ads("getStatistics",
    ids_type="campaign", ids=json.dumps([123, 124]),
    period="day", date_from="2026-04-16", date_to="2026-04-22"
)

# Статистика по объявлениям
stats = vk_ads("getStatistics",
    ids_type="ad", ids=json.dumps([456, 457]),
    period="overall", date_from="2026-04-01", date_to="2026-04-22"
)

# period: day | month | year | overall

# Демография аудитории
demo = vk_ads("getDemographics",
    ids_type="campaign", ids=json.dumps([123]),
    period="day", date_from="2026-04-22", date_to="2026-04-22"
)
```

#### Аудитории и ретаргетинг
```python
# Списки ретаргетинга
audiences = vk_ads("getRetargetingGroups")

# Создать аудиторию из сайта (пиксель)
new_aud = vk_ads("createRetargetingGroup",
    name="Посетители сайта 30д",
    lifetime=30,              # дней хранения
    is_audience=1,
)

# Lookalike на основе существующей аудитории
lookalike = vk_ads("createLookalikeRequest",
    source_type="retargeting_group",
    retargeting_group_id=789,
)

# Интересы (таргетинг)
categories = vk_ads("getCategories")  # список всех категорий интересов
```

#### Управление бюджетом
```python
# Баланс аккаунта
balance = vk_ads("getBudget")  # {"amount": "5000.00", "currency": "RUR"}

# Изменить лимит кампании
vk_ads("updateCampaigns", data=json.dumps([{"id": 123, "day_limit": 2000}]))
```

---

### Яндекс.Диск
**Токен:** `YADISK_TOKEN`  
**Документация:** https://yandex.ru/dev/disk/api/  
**9 200+ фото с AI-описаниями**  
**MCP:** `mcp__aidacamp-tools__photos` (предпочтительно для поиска)

#### Базовая функция
```python
import urllib.request, urllib.parse, json, os

def yadisk(method, path="", **params):
    p = {"path": path, **params} if path else params
    url = f"https://cloud-api.yandex.net/v1/disk/{method}?{urllib.parse.urlencode(p)}"
    req = urllib.request.Request(url, headers={"Authorization": f"OAuth {os.environ['YADISK_TOKEN']}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())
```

#### Операции с файлами и папками
```python
# Список файлов в папке
items = yadisk("resources", "disk:/Фото/2025", limit=50, sort="modified")
files = items["_embedded"]["items"]  # [{name, path, type, modified, size}, ...]

# Получить информацию о файле
info = yadisk("resources", "disk:/Фото/2025/photo.jpg")

# Скачать файл (получить ссылку)
dl = yadisk("resources/download", "disk:/Фото/2025/photo.jpg")
download_url = dl["href"]  # временная ссылка для скачивания

# Получить публичную ссылку (publish)
req = urllib.request.Request(
    f"https://cloud-api.yandex.net/v1/disk/resources/publish?path=disk:/Фото/2025/photo.jpg",
    method="PUT",
    headers={"Authorization": f"OAuth {os.environ['YADISK_TOKEN']}"}
)
urllib.request.urlopen(req, timeout=20)
info = yadisk("resources", "disk:/Фото/2025/photo.jpg")
public_url = info["public_url"]

# Создать папку
req = urllib.request.Request(
    f"https://cloud-api.yandex.net/v1/disk/resources?path=disk:/Новая+папка",
    method="PUT",
    headers={"Authorization": f"OAuth {os.environ['YADISK_TOKEN']}"}
)
urllib.request.urlopen(req, timeout=20)

# Загрузить файл
upload_info = yadisk("resources/upload", "disk:/Путь/файл.jpg", overwrite="true")
upload_url = upload_info["href"]
with open("local_file.jpg", "rb") as f:
    req = urllib.request.Request(upload_url, data=f.read(), method="PUT")
    urllib.request.urlopen(req, timeout=60)

# Копировать / переместить
req = urllib.request.Request(
    "https://cloud-api.yandex.net/v1/disk/resources/copy?" +
    urllib.parse.urlencode({"from": "disk:/Источник/файл.jpg", "path": "disk:/Цель/файл.jpg"}),
    method="POST",
    headers={"Authorization": f"OAuth {os.environ['YADISK_TOKEN']}"}
)
urllib.request.urlopen(req, timeout=20)

# Удалить (в корзину)
req = urllib.request.Request(
    f"https://cloud-api.yandex.net/v1/disk/resources?path=disk:/ненужный-файл.jpg&permanently=false",
    method="DELETE",
    headers={"Authorization": f"OAuth {os.environ['YADISK_TOKEN']}"}
)
urllib.request.urlopen(req, timeout=20)

# Поиск файлов по имени
results = yadisk("resources/files", limit=100, media_type="image", sort="modified")
all_images = results["items"]

# Плоский список всех файлов (без структуры папок)
all_files = yadisk("resources/files", limit=1000, fields="items.name,items.path,items.modified")
```

---

### Яндекс.Wordstat
**Токен:** `WORDSTAT_TOKEN`  
**Документация:** https://yandex.ru/dev/wordstat/doc/  
**API URL:** `https://api.wordstat.yandex.com/v2/`

> Wordstat API 2.0 (JSON) — частотность запросов, похожие фразы, сезонность.  
> Лимит: 30 запросов/сек, 500 000 фраз/месяц.

```python
import urllib.request, json, os

def wordstat(method, body):
    req = urllib.request.Request(
        f"https://api.wordstat.yandex.com/v2/{method}",
        data=json.dumps(body).encode(),
        headers={
            "Authorization": f"OAuth {os.environ['WORDSTAT_TOKEN']}",
            "Content-Type": "application/json",
        }
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

# 1. Частотность фраз (wordStat) — базовый запрос
resp = wordstat("wordsByPhrases", {
    "phrases": ["детский лагерь программирование", "it лагерь москва", "лагерь кодинг"],
    "regions": [213, 1],  # 213=Москва, 1=Санкт-Петербург (пустой=[]=все регионы)
})
# resp = {"phrases": [{"phrase": "...", "shows": 12345, "words": [...]}, ...]}

# 2. Похожие фразы (подбор ключей)
resp = wordstat("phrasesByWord", {
    "phrase": "it лагерь",
    "regions": [],
    "limit": 50,
})
suggestions = resp["phrases"]  # [{phrase, shows}, ...]

# 3. Динамика по месяцам (seasonality)
resp = wordstat("wordsByPhrasesDynamic", {
    "phrases": ["детский лагерь"],
    "regions": [],
    "granularity": "month",  # month | week
    "dateFrom": "2025-01-01",
    "dateTo": "2026-04-01",
})
# resp = {"phrases": [{"phrase": "...", "dynamic": [{"date": "2025-01", "shows": 8000}, ...]}]}

# 4. Частотность с операторами (как в интерфейсе Wordstat)
# "!лагерь !программирование" — точная форма
# "[лагерь программирование]" — точный порядок
resp = wordstat("wordsByPhrases", {
    "phrases": ["!детский !лагерь", "[лагерь программирование]"],
    "regions": [213],
})

# Практический пример: топ запросов для анализа семантики
def get_keywords_frequency(keywords_list, regions=[213]):
    chunks = [keywords_list[i:i+100] for i in range(0, len(keywords_list), 100)]
    results = {}
    for chunk in chunks:
        resp = wordstat("wordsByPhrases", {"phrases": chunk, "regions": regions})
        for item in resp.get("phrases", []):
            results[item["phrase"]] = item["shows"]
    return results
```

---

### Яндекс.Вебмастер
**Токен:** `WEBMASTER_TOKEN` (fallback `YANDEX_METRIKA_TOKEN`), `WEBMASTER_USER_ID`  
**Код:** `~/MCP/remote-mcp/lib/run/webmaster.mjs`  
**Вызов:** `run(service="webmaster", action="...", params={...})`

> Действия: `queries`, `sitemaps`, `hosts`, `indexing`, `errors`, `recrawl`, `ping_sitemap`.

**⚠️ Грабли — для любого домена кроме aidacamp.ru нужен `host_id`.**
Если его не передать, сервер молча берёт дефолт `https:aidacamp.ru:443`
(см. `webmaster.mjs:11`) — переобход codims.ru/icepartners.ru/vlad-a.ru
без этого параметра падает с `400 INVALID_URL` (запрос уходит на хост
aidacamp с чужим URL). Инцидент 2026-07-10: полчаса потратили на это,
пока не открыли код — площадка была подключена и верифицирована всё время.

Формат `host_id`: `https:<домен>:443` (без `//`, порт обязателен).
Список подключённых площадок и их `host_id` — action `hosts`.

```python
# Переобход страницы на aidacamp.ru — host_id не нужен (дефолт)
run(service="webmaster", action="recrawl", params={
    "urls": ["https://aidacamp.ru/lager-v-moskve/"]
})

# Переобход на ЛЮБОМ другом домене — host_id ОБЯЗАТЕЛЕН
run(service="webmaster", action="recrawl", params={
    "host_id": "https:codims.ru:443",
    "urls": ["https://codims.ru/gorodskoy-lager/"]
})

# Список подключённых площадок (проверить host_id перед первым вызовом)
run(service="webmaster", action="hosts", params={})
```

Известные `host_id`: `https:aidacamp.ru:443` (дефолт), `https:codims.ru:443`,
`https:icepartners.ru:443`, `https:vlad-a.ru:443`, `https:k-d-a.ru:443`,
`https:code-rock.ru:443`.

---

### DataForSEO
**Ключи:** `DATAFORSEO_LOGIN`, `DATAFORSEO_KEY`  
**Документация:** https://docs.dataforseo.com/  
**API URL:** `https://api.dataforseo.com/v3/`

> REST API с Basic Auth. Асинхронные задачи: POST task → GET results.  
> Позиции, SERP, keyword data, backlinks, на-page SEO.

```python
import urllib.request, urllib.parse, json, os, base64

def dfs_auth():
    creds = f"{os.environ['DATAFORSEO_LOGIN']}:{os.environ['DATAFORSEO_KEY']}"
    return "Basic " + base64.b64encode(creds.encode()).decode()

def dfs_post(endpoint, body):
    req = urllib.request.Request(
        f"https://api.dataforseo.com/v3/{endpoint}",
        data=json.dumps(body).encode(),
        headers={"Authorization": dfs_auth(), "Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

def dfs_get(endpoint):
    req = urllib.request.Request(
        f"https://api.dataforseo.com/v3/{endpoint}",
        headers={"Authorization": dfs_auth()}
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

# 1. SERP — позиции в Google по ключевым словам (асинхронный)
resp = dfs_post("serp/google/organic/task_post", [{
    "keyword": "детский лагерь программирование",
    "location_code": 2643,    # 2643=Russia, 1012840=Москва
    "language_code": "ru",
    "device": "desktop",
    "depth": 10,              # сколько позиций проверить
}])
task_id = resp["tasks"][0]["id"]

# Получить результат (через ~10-30 сек)
result = dfs_get(f"serp/google/organic/task_get/advanced/{task_id}")
positions = result["tasks"][0]["result"][0]["items"]
# [{rank_group, rank_absolute, url, title, description}, ...]

# 2. SERP — мгновенный Live (дороже, но без ожидания)
resp = dfs_post("serp/google/organic/live/advanced", [{
    "keyword": "it лагерь москва 2026",
    "location_code": 1012840,
    "language_code": "ru",
    "device": "mobile",
    "depth": 20,
}])
items = resp["tasks"][0]["result"][0]["items"]

# 3. Keyword data — объём запросов через Google Keyword Planner
resp = dfs_post("keywords_data/google_ads/search_volume/live", [{
    "keywords": ["детский лагерь", "it лагерь", "программирование для детей"],
    "location_code": 2643,
    "language_code": "ru",
    "date_from": "2025-05-01",
    "date_to": "2026-04-01",
}])
kw_data = resp["tasks"][0]["result"]
# [{"keyword":"...", "search_volume":12000, "competition":0.45, "cpc":2.5, "monthly_searches":[...]}]

# 4. Related keywords (семантические подсказки)
resp = dfs_post("keywords_data/google_ads/keywords_for_keywords/live", [{
    "keywords": ["it лагерь"],
    "location_code": 2643,
    "language_code": "ru",
}])

# 5. Позиции нашего сайта (Domain rank tracker)
resp = dfs_post("serp/google/organic/task_post", [{
    "keyword": "айдакемп",
    "location_code": 2643,
    "language_code": "ru",
    "depth": 100,
}])

# 6. On-page SEO аудит
resp = dfs_post("on_page/task_post", [{
    "target": "aidacamp.ru",
    "max_crawl_pages": 100,
    "enable_javascript": True,
}])
task_id = resp["tasks"][0]["id"]
# Позже:
audit = dfs_get(f"on_page/pages?id={task_id}&limit=20")

# 7. Backlinks
resp = dfs_post("backlinks/summary/live", [{
    "target": "aidacamp.ru",
    "include_subdomains": True,
}])
backlink_summary = resp["tasks"][0]["result"][0]
# {total_count, external_links_count, referring_domains, rank}
```

---

### Microsoft Clarity
**Токен:** `CLARITY_TOKEN`  
**MCP:** `mcp__aidacamp-tools__clarity` (предпочтительно)

```python
# Через MCP:
# mcp__aidacamp-tools__clarity(action="sessions", numDays=7)
# mcp__aidacamp-tools__clarity(action="pages", numDays=30)
# mcp__aidacamp-tools__clarity(action="heatmap", url="https://aidacamp.ru")

# Напрямую (Clarity API v1):
import urllib.request, json, os

BASE = "https://www.clarity.ms/api/v1"

def clarity(endpoint, params={}):
    url = f"{BASE}/{endpoint}?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {os.environ['CLARITY_TOKEN']}"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())

# Ключевые метрики проекта
metrics = clarity("projects/metrics")

# Страницы с наибольшим rage-click
pages = clarity("projects/pages", {"numDays": 30, "sortBy": "rageClicks"})

# Сессии с фильтрами
sessions = clarity("projects/sessions", {
    "numDays": 7,
    "device": "mobile",
    "minScrollDepth": 50,  # прокрутили хотя бы 50%
})
```

---

### Google PageSpeed
**Ключ:** `PAGESPEED_KEY`  
**MCP:** `mcp__aidacamp-tools__pagespeed`

```python
# Через MCP:
# mcp__aidacamp-tools__pagespeed(url="https://aidacamp.ru", strategy="mobile")

import urllib.request, urllib.parse, json, os

def pagespeed(url, strategy="mobile"):
    params = urllib.parse.urlencode({
        "url": url,
        "strategy": strategy,  # mobile | desktop
        "key": os.environ["PAGESPEED_KEY"],
        "category": "performance",  # + accessibility, seo, best-practices
    })
    with urllib.request.urlopen(
        f"https://www.googleapis.com/pagespeedonline/v5/runPagespeed?{params}", timeout=30
    ) as r:
        data = json.loads(r.read())

    lhr = data["lighthouseResult"]
    cats = lhr["categories"]
    audits = lhr["audits"]
    return {
        "score": round(cats["performance"]["score"] * 100),
        "lcp": audits["largest-contentful-paint"]["displayValue"],
        "fid": audits["max-potential-fid"]["displayValue"],
        "cls": audits["cumulative-layout-shift"]["displayValue"],
        "fcp": audits["first-contentful-paint"]["displayValue"],
        "ttfb": audits["server-response-time"]["displayValue"],
    }

# Использование:
mobile  = pagespeed("https://aidacamp.ru", "mobile")
desktop = pagespeed("https://aidacamp.ru", "desktop")
```

---

### OpenRouter (LLM)
**Ключ:** `OPENROUTER_KEY`  
**Модели:** `anthropic/claude-3-5-haiku`, `anthropic/claude-sonnet-4-5`, `openai/gpt-4o`, `meta-llama/llama-3-3-70b-instruct`

```python
import urllib.request, json, os

def llm(system, user, model="anthropic/claude-3-5-haiku", max_tokens=500):
    body = json.dumps({
        "model": model,
        "messages": [{"role": "system", "content": system},
                     {"role": "user",   "content": user}],
        "max_tokens": max_tokens,
    }).encode()
    req = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=body,
        headers={
            "Authorization": f"Bearer {os.environ['OPENROUTER_KEY']}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://aidacamp.ru",
        }
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())["choices"][0]["message"]["content"].strip()
```

---

### Anthropic Claude (напрямую)
**Ключ:** `ANTHROPIC_API_KEY`  
**Модели:** `claude-sonnet-4-5`, `claude-haiku-4-5`, `claude-opus-4-5`

```python
body = json.dumps({
    "model": "claude-sonnet-4-5",
    "max_tokens": 1024,
    "messages": [{"role": "user", "content": "..."}]
}).encode()
req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=body, headers={
    "x-api-key": os.environ["ANTHROPIC_API_KEY"],
    "anthropic-version": "2023-06-01",
    "content-type": "application/json",
})
```

---

### Telegram Bot
**Токен:** `TELEGRAM_BOT_TOKEN`  
**Основной чат:** `DAILY_DIGEST_CHAT_ID=244314247`

```python
import urllib.request, json, os

def tg_send(text, chat_id=None, parse_mode="HTML", keyboard=None):
    chat_id = chat_id or os.environ.get("DAILY_DIGEST_CHAT_ID", "244314247")
    payload = {"chat_id": chat_id, "text": text, "parse_mode": parse_mode}
    if keyboard:
        payload["reply_markup"] = {"inline_keyboard": keyboard}
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/sendMessage",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}
    )
    urllib.request.urlopen(req, timeout=10)

def tg_photo(photo_url, caption="", chat_id=None):
    chat_id = chat_id or os.environ.get("DAILY_DIGEST_CHAT_ID", "244314247")
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/sendPhoto",
        data=json.dumps({"chat_id": chat_id, "photo": photo_url, "caption": caption}).encode(),
        headers={"Content-Type": "application/json"}
    )
    urllib.request.urlopen(req, timeout=15)
```

---

### АльфаCRM
**Ключи:** `ALFACRM_API_KEY`, `ALFACRM_HOST`, `ALFACRM_EMAIL`, `ALFACRM_X_APP_KEY`  
**Ветки:** `ALFACRM_BRANCH_CAMP`, `ALFACRM_BRANCH_KODIT`  
**MCP:** `mcp__aidacamp-tools__direct_leads` и другие `direct_*` инструменты

---

### Green API (WhatsApp / Telegram gateway)
**3 инстанса** (аккаунт `va@icepartners.ru`):
- `GREENAPI_INSTANCE_ID=4100566778` — **Telegram** Дарьи (`2040464481`); API host `api.greenapi.com`
- `GREENAPI_SCHOOL_INSTANCE_ID=4100613561` — **Telegram** школы АйДаКодить
- `GREENAPI_WA_INSTANCE_ID=1105659052` — **WhatsApp** Дарьи (`79688086455`); API host `api.green-api.com`; входящие/исходящие → вебхук `https://aidacamp.ru/api/tg-debug` → `ai_dialogs` (`source=wa_gapi`)

> ⚠️ Исторически `4100566778`/`4100613561` были WhatsApp, сейчас переключены на **Telegram** (`getSettings.typeInstance=telegram`). Реальный WhatsApp — только `1105659052`.

```python
def green_send(phone, message, instance_id, token, channel="wa"):
    chat_id = f"{phone}@c.us" if channel == "wa" else f"{phone}@telegram.org"
    url = f"https://api.green-api.com/waInstance{instance_id}/sendMessage/{token}"
    body = json.dumps({"chatId": chat_id, "message": message}).encode()
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read())
```

---

### Почта — `run(service="mail")` (IMAP/SMTP, с 29.07.2026)

**Ключи:** `CODIMS_MAIL_USER` / `CODIMS_MAIL_TOKEN` (OAuth-токен Яндекса, scopes `mail:imap_full` + `mail:smtp`)
**Ящик по умолчанию:** `hello@codims.ru` — он же публичный адрес на aidacamp.ru (`src/data/contacts.ts` → `EMAIL`)
**Код:** `remote-mcp/lib/run/mail.mjs` в репо MCP — чистый `node:tls`, без зависимостей

```
run(service="mail", action="folders")                       // папки ящика
run(service="mail", action="list",  params={folder:"INBOX", limit:20})
run(service="mail", action="search", params={unseen:true, since:"25-Jul-2026", from:"..."})
run(service="mail", action="read",  params={uid:30431, folder:"INBOX"})
run(service="mail", action="draft", params={to:"x@y.ru", subject:"...", text:"...", from_name:"Дарья Афанасьева, АйДаКемп"})
run(service="mail", action="send",  params={to:"x@y.ru", subject:"...", text:"...", confirm:true})
```

- **Черновик (`draft`) — способ по умолчанию:** письмо кладётся в «Черновики», человек проверяет и жмёт «Отправить».
- **`send` без `confirm:true` заблокирован** — письмо наружу уходит только по прямому решению человека. При отправке копия сама кладётся в «Отправленные» (Яндекс по SMTP этого не делает).
- **Отложенной отправки в API нет** — только кнопка «Отправить позже» на черновике в веб-интерфейсе Яндекс.Почты.
- **Почта `aidacamp.ru` — НЕ на Яндексе** (MX → `beget.com`), для неё зарезервирован `account:"aidacamp"`: нужны `AIDACAMP_MAIL_USER`/`AIDACAMP_MAIL_PASSWORD` + `AIDACAMP_MAIL_IMAP`/`AIDACAMP_MAIL_SMTP` в `.env`.
- Яндекс 360 Admin API (`api360.yandex.net`) отправку/чтение писем **не умеет** — только настройки ящиков и правила, поэтому здесь именно IMAP/SMTP.

---

### Kinescope (видеохостинг)
**Токен:** `KINESCOPE_TOKEN`  
**Документация:** https://kinescope.io/api/

```python
import urllib.request, json, os

def kinescope(method, path, body=None):
    req = urllib.request.Request(
        f"https://api.kinescope.io/v1/{path}",
        data=json.dumps(body).encode() if body else None,
        method=method,
        headers={
            "Authorization": f"Bearer {os.environ['KINESCOPE_TOKEN']}",
            "Content-Type": "application/json",
        }
    )
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())

# Список видео
videos = kinescope("GET", "videos?per_page=50")

# Получить embed-ссылку
video = kinescope("GET", "videos/{video_id}")
embed_url = f"https://kinescope.io/{video['id']}"  # iframe src

# Статистика просмотров
stats = kinescope("GET", f"videos/{video_id}/statistics")

---

## 🛠 MCP ИНСТРУМЕНТЫ (`mcp__aidacamp-tools__*`)

Доступны всегда когда агент работает через Claude. Не требуют явного указания токенов.

| Инструмент | Что делает |
|---|---|
| `ssh` | Выполнить команду на сервере (⚠ хост `159.194.223.55` — Beget, выведен из эксплуатации; куда сейчас указывает регистрация — уточнить) |
| `stats` | Аналитика: Direct, Metrika, VK за период |
| `photos` | Поиск фото на Яндекс.Диске по описанию |
| `browser_agent` | Playwright: скриншот, скрапинг, PDF, HAR |
| `clarity` | Данные Microsoft Clarity (сессии, карты кликов) |
| `pagespeed` | Google PageSpeed аудит |
| `image_edit` | Редактирование изображений |
| `vk_campaigns` | Кампании VK Реклама |
| `vk_ads_stats` | Статистика VK Реклама |
| `vk_manage_ad` | Создание/изменение объявлений VK |
| `direct_campaigns` | Кампании Яндекс.Директ |
| `direct_reports` | Отчёты Директ |
| `direct_leads` | Лиды из АльфаCRM |
| `direct_manage_campaign` | Управление кампаниями Директ |
| `files` | Файлы на сервере: action read/write/list/mkdir (read_file/write_file/list_directory/create_directory слиты в один тул 20.09.2026, PR #13) |
| `diagnostics` | Диагностика сервера |

---

## 🌐 ИНТЕРАКТИВНОЕ УПРАВЛЕНИЕ БРАУЗЕРОМ (локальный Chrome, живые сессии)

⚠️ **`Chrome MCP` / `Claude in Chrome` — ЗАПРЕЩЕНЫ правилом проекта** (см. `CLAUDE.md` → «Используй только aidacamp-tools MCP»). Не вызывать, не предлагать, не документировать как рабочий вариант — только два инструмента ниже.

Отличается от `browser_agent` выше (MCP-инструмент, server-side Playwright через SSH — для скрапинга/скриншотов aidacamp.ru без интерактивности). Этот раздел — про управление РЕАЛЬНЫМ Chrome на Маке пользователя с живыми залогиненными сессиями: личные кабинеты, соцсети, сторонние сервисы.

**Два уровня — эскалируй по возрастанию, начинай всегда с первого:**

### 1. Playwright MCP `--extension` (дефолт)

Подключён глобально (`claude mcp add --scope user playwright -- npx @playwright/mcp@latest --extension`, `--scope user`). Работает в реальном Chrome пользователя через официальное расширение «Playwright Extension» (Chrome Web Store, id `mmlmfjhmonkocbjadbfplnigmagldckm`) — при первом действии всплывает выбор вкладки, дальше живая сессия с логинами.

Когда использовать: навигация/клики/чтение DOM/скриншоты/формы на любом сайте, где нужна текущая сессия пользователя. Industrial-grade auto-wait, надёжные локаторы, загрузка файлов через `setInputFiles`.

Ограничение: `newCDPSession` запрещён — не годится для приватных CDP-трюков (см. уровень 2).

### 2. agent-browser (сырой CDP — эскалация)

CLI с демоном (`~/.claude/skills/agent-browser`, `npm i -g agent-browser`), профиль Chrome «Profile 1» = Дарья (используется для автопостинга Дзен/VK, отдельная headed-сессия с логином).

Когда использовать: сайт активно ломает synthetic paste/type/drag через JS-события (проверено на редакторе Дзена, Draft.js — content-script/execCommand/synthetic paste рушат Draft.js, `isTrusted`-проверка блокирует загрузку файлов). Единственный уровень с полным CDP: `agent-browser get cdp-url` → подключение по WebSocket напрямую → `Input.dispatchKeyEvent {commands:['Paste']}` для нативной вставки из системного буфера, `DOM.setFileInputFiles` для загрузки файлов в обход `isTrusted`-проверки.

Требует ручных скриптов — см. `~/MCP/social-poster/zen-scripts/` и полный рецепт для Дзена в памяти агента (`reference_browser_automation_stack.md`).

### Решётка выбора

| Задача | Инструмент |
|---|---|
| Прочитать/кликнуть/скрин/заполнить форму на любом сайте | Playwright MCP `--extension` |
| Сайт блокирует вставку/тайп через JS (Draft.js и т.п.) | agent-browser (сырой CDP) |
| Скрапинг/PDF/HAR по aidacamp.ru без интерактивности | `browser_agent` (MCP, server-side, выше) |

**Запрещено:** Kapture, Desktop Commander для браузера, Chrome MCP, Claude in Chrome, computer-use для веб-страниц (только для нативных десктоп-приложений — Finder, Notes и т.п.).

---

## 🗄 ЛОКАЛЬНАЯ БД PostgreSQL (только CRM-данные)

Хост: `localhost` (только с сервера), БД: `aidacamp`, пользователь: `postgres`  
**Что хранится:** контакты, переписки, заметки менеджеров — то чего нет во внешних системах.  
**Что НЕ хранится:** рекламная статистика (Direct, Metrika, VK) — берём из API.

```
crm_contacts          — клиенты из АльфаCRM
crm_contact_contexts  — AI-резюме клиентов (обогащение)
crm_manager_notes     — заметки менеджеров
crm_coach_logs        — логи AI-коуча
ai_dialogs            — переписки WA + TG
ai_tg_users           — маппинг телефон → TG peer_id
```

---

## 📤 ЗАГРУЗКА ФАЙЛОВ НА СЕРВЕР

> ⚠️ Целевой хост в примерах — Beget `159.194.223.55`, выведен из эксплуатации
> (19.11.2026; актуальная схема — [`docs/DEPLOY.md`](docs/DEPLOY.md)). Куда грузить
> файлы в новой инфраструктуре — уточнить.

> ⚠️ **УСТАРЕЛО (13.07.2026): `Desktop_Commander` полностью удалён** (см. `reference_desktop_commander_idle_shutdown` в памяти агента — регулярно «зависал» на простое ~4 мин). Рецепт ниже больше не работает как описано. Актуальный способ — см. «ОТДАТЬ ФАЙЛ ВНЕШНЕМУ API ПО ССЫЛКЕ» чуть ниже, либо прямой SCP по SSH-ключу без Desktop Commander.

**Два шага, без вариантов (АРХИВ, для истории; `write_file` ниже читать как `files(action="write", ...)` — тул переименован 20.09.2026):**
1. `aidacamp_tools.files(action="write", path=..., content=...)` → записать на Мак (локально)
2. `scp -i ~/.ssh/aidacamp_prod /путь/на/маке root@159.194.223.55:/путь/на/сервере` (Bash, напрямую — `Desktop_Commander` удалён 13.07.2026) → скопировать на сервер

Всё. 0.44 секунды. Работает с кириллицей, любыми размерами, без проблем.

```
# Пример: положить скилл на сервер
aidacamp_tools.files(
    action="write",
    path="/Users/vladimirafanasev/Aidacamp-cloude/.claude/skills/мой-скилл.md",
    content="полный текст"
)
# затем Bash:
scp -i ~/.ssh/aidacamp_prod \
    /Users/vladimirafanasev/Aidacamp-cloude/.claude/skills/мой-скилл.md \
    root@159.194.223.55:/opt/aidacamp-build/.claude/skills/мой-скилл.md
```

**ЗАПРЕЩЕНО:**
- base64 + chunking
- SSH heredoc с кириллицей (таймаутится на больших файлах)
- `aidacamp_tools.files(action="write", ...)` на серверный путь /opt/... (он локальный, ENOENT)

**Канонические пути для скиллов:**
- Мак:    `/Users/vladimirafanasev/Aidacamp-cloude/.claude/skills/`
- Сервер: `/opt/aidacamp-build/.claude/skills/`

---

## 🔗 ОТДАТЬ ЛОКАЛЬНЫЙ ФАЙЛ ВНЕШНЕМУ API ПО ССЫЛКЕ (проверено 13.07.2026)

Когда стороннему API (Replicate, любой другой генератор по URL) нужна публичная ссылка на файл (картинка/видео с диска) — **не использовать сторонние хостинги вроде tmpfiles.org** (без авторизации, эфемерные, потенциальная утечка данных). Своя площадка уже есть и отдаёт публично:

```
aidacamp_tools.files(
    action="write",
    path="/var/www/aidacamp-media/tmp/<имя-файла>",
    content="<base64 для бинарных / текст как есть>",
    encoding="base64"   # для картинок/видео; "utf8" по умолчанию для текста
)
# → сразу доступно по адресу:
# https://dev.aidacamp.ru/media/tmp/<имя-файла>
```

Работает потому что `files(action="write", ...)` в текущей регистрации `aidacamp-tools` (HTTP-транспорт на `dev.aidacamp.ru/mcp`) пишет **прямо на сервер**, а nginx-конфиг `aidacamp-dev.conf:308` отдаёт весь `/var/www/aidacamp-media/` целиком по префиксу `/media/` (`location ^~ /media/ { alias /var/www/aidacamp-media/; }`) — вложенные подпапки типа `tmp/` работают из коробки, ничего доп. настраивать не нужно. Проверено сквозным тестом: запись → `curl` → HTTP 200 с верным содержимым.

**Важно:**
- Только `dev.aidacamp.ru` (закрыт от индексации) — на проде `/media/` location нет, специально.
- Файлы в `tmp/` НЕ чистятся автоматически — удалять вручную по SSH после использования (`rm /var/www/aidacamp-media/tmp/<файл>`), иначе будут копиться. Если нужен регулярный клининг — заводить отдельный cron осознанно, не по умолчанию.
- Не путать с `images/`, `videos/`, `docs/` — это постоянное хранилище сайта (см. правило «Медиа и файлы» в `CLAUDE.md`); `tmp/` — только для одноразовой передачи внешним API.

---

## ⏳ ДОЛГОЕ ОЖИДАНИЕ / ПОЛЛИНГ ВНЕШНЕГО API (Replicate и подобные) — НЕ через `sleep` в MCP-вызове

**Правило:** ни один tool-call не должен сам ждать больше нескольких секунд (`sleep N`, цепочка из нескольких блокирующих запросов). У клиента (особенно у Claude Desktop, см. память `project_mcp_crash_diagnosis`) есть свой независимый от сервера тайм-аут — если он сработает посреди ожидания, работа на сервере может успешно завершиться, а результат потеряется (Replicate удаляет `output` файла через некоторое время после готовности — `data_removed: true`, если не скачать вовремя; **инцидент 13.07.2026** — так потеряли 4 из 8 сгенерированных видео).

**Правильный паттерн — поллинг живёт на сервере, а не в вызове:**

```bash
# Запустить в фоне на сервере (через tmux-сессию cc или nohup) — вызов возвращается мгновенно:
nohup /opt/scripts/replicate-poll.sh /opt/vlad-a/app/replicate-rescued <id1> <id2> ... > /opt/vlad-a/app/replicate-rescued/poll.log 2>&1 &
disown

# Проверять готовность короткими вызовами (не sleep!), раз в минуту-другую:
mcp__aidacamp-tools__ssh: tail -20 /opt/vlad-a/app/replicate-rescued/poll.log
```

`/opt/scripts/replicate-poll.sh <outdir> <id...>` (написан и проверен 13.07.2026) сам ждёт готовности (интервал 15с, потолок 30 мин), сам скачивает готовое видео в `<outdir>/<id>.mp4`, пишет статус в лог. Токен ищет тем же способом, что уже принят в проекте (`REPLICATE_API_TOKEN` из окружения либо `r8_...` в `/opt/*/.env*`).

С 17.07.2026 при `succeeded` скрипт дополнительно скачивает **все** output-URL в постоянное хранилище `/var/www/aidacamp-media/replicate/<prediction_id>/` (+ там же `prediction.json` с ответом API) и пишет пути в лог — оплаченный результат больше не теряется, даже если про `<outdir>` забыли.
Перед скачиванием проверяется диск: при < 5 ГБ свободного — 🚨-алерт в лог вместо скачивания (URL-ы остаются в `prediction.json` — освободить место и скачать вручную, пока Replicate не удалил output).

Тот же принцип — для любой другой долгой операции (не только Replicate): фон на сервере (`nohup`/tmux/systemd) + лог-файл + короткие проверки. Ничего никогда не ждать одним вызовом дольше пары секунд.

### Reaper осиротевших headless Chrome (agent-browser)

**Инцидент 11.08.2026:** `agent-browser` не чистит Chrome-процессы прошлых сессий — накопилось 58 осиротевших (3.3 ГБ, группы висели 8ч–1сутки) → RAM исчерпана → своп-трэшинг (`vmstat`: постоянные si/so, `bi` до 525k) → load average ~16 на 4 ядрах при почти нулевом полезном CPU (`us` 2.3%). Утечка воспроизводится: за ~13ч после ручной чистки накопилась снова.

**Предохранитель:** [`scripts/server/agent-browser-reaper.sh`](scripts/server/agent-browser-reaper.sh) (копия на сервере — `/opt/scripts/agent-browser-reaper.sh`) + systemd `agent-browser-reaper.timer` (hourly). Убивает `agent-browser` Chrome старше `THRESHOLD_SEC` (по умолчанию 4ч), **кроме** процессов в cgroup управляемого юнита `agent-browser-chrome.service` (список берётся из `/sys/fs/cgroup/system.slice/agent-browser-chrome.service/cgroup.procs`) — так живой рабочий Chrome не трогается, даже если он сам живёт дольше порога. Fail-safe: если cgroup юнита не читается — скрипт не убивает ничего (лучше пропустить цикл, чем случайно снести управляемый процесс).

```bash
# Проверка без убийства (лог, ничего не убивает):
DRY_RUN=1 /opt/scripts/agent-browser-reaper.sh && tail -20 /var/log/agent-browser-reaper.log

# Статус таймера / последний прогон:
systemctl list-timers agent-browser-reaper.timer
systemctl status agent-browser-reaper.service
```

⚠️ Скрипт лежит в git как источник правды для аудита/изменений — при правке в репо синхронизировать на сервер вручную (`scp` + `chmod +x`), автодеплоя на `/opt/scripts/` нет.

---

## 🔄 ОБМЕН АРТЕФАКТАМИ CODEX ↔ CLAUDE (`_notes/codex-exchange/`)

Codex CLI и Claude Code работают на одном маке — общая файловая система, поэтому обмен файлами не требует интеграции, только конвенцию путей. Три канала под разные задачи:

- **Итог задачи (summary + лог)** — пишет `codex-task.sh` автоматически, оформлять не нужно: `~/.claude/agent-results/codex-<slug>.md` + `~/.claude/logs/codex-<slug>.log` (детали — `~/.claude/CLAUDE.md` → «Codex CLI доступен локально»).
- **Codex → Claude, сырые/объёмные данные** (списки, CSV/JSON, скриншоты — что не влезает в summary-md) — `_notes/codex-exchange/<slug>/output/`. В брифе для `codex-task.sh` явно указать этот путь как место для файлов.
- **Claude → Codex, входные данные** (списки/файлы, которые не влезают в текст брифа) — `_notes/codex-exchange/<slug>/input/`. Claude кладёт файл(ы) туда до запуска `codex-task.sh`, путь передаёт в брифе.

`<slug>` — тот же, что в `codex-task.sh <slug> "..."`, чтобы результат/лог/обменные файлы искались по одному имени.

```bash
# Claude готовит входные данные для Codex
mkdir -p _notes/codex-exchange/labrika-meta-batch/input
cp /tmp/urls.csv _notes/codex-exchange/labrika-meta-batch/input/

~/agent-context/scripts/codex-task.sh labrika-meta-batch \
  "Прочитай _notes/codex-exchange/labrika-meta-batch/input/urls.csv (список URL),
   для каждого проверь meta title/description через Labrika,
   результат — CSV в _notes/codex-exchange/labrika-meta-batch/output/report.csv"

# Позже Claude проверяет и забирает результат
tail -20 ~/.claude/logs/codex-labrika-meta-batch.log
cat _notes/codex-exchange/labrika-meta-batch/output/report.csv
```

**Правила:**
- Папка `<slug>/` — на время задачи. Как только результат прочитан и перенесён по назначению (отчёт, код, Reports Hub) — удалять, не копить.
- В git не попадает: `_notes/codex-exchange/*` в `.gitignore`, кроме `README.md` — рабочие файлы транзитные, не документация.
- Не путать с `/.codex-artifacts/` в `.gitignore` — старая запись под мусор в корне репо (скриншоты/дампы браузерных сессий), к этой конвенции отношения не имеет.

---

## 🖥 СЕРВЕР `159.194.223.55` — ⚠ УСТАРЕЛО (Beget, выведен из эксплуатации 19.11.2026)

> Карта сервисов ниже — историческая (хост выведен; где эти сервисы работают теперь — уточнить). Актуальная схема — [`docs/DEPLOY.md`](docs/DEPLOY.md).

**Подключение через MCP:** `mcp__aidacamp-tools__ssh`  
**Прямо:** `ssh -i ~/.ssh/aidacamp_prod root@159.194.223.55`  

| Сервис | Порт | Что |
|---|---|---|
| `aidacamp-mcp.service` | 3010 | MCP-сервер для агентов |
| `crm-panel-api.service` | 6300 | CRM панель реактивации |
| `aidacamp-fasttrack.service` | — | Форма лидов → АльфаCRM |
| `n8n` (docker) | 5678 | Автоматизация (n8n) |
| `nginx` | 80/443 | Прокси aidacamp.ru |
| `postgresql` | 5432 | БД (только localhost) |

Логи: `/var/log/`, `/opt/aidacamp-tools/*.log`, `/tmp/*.log`

---

## ⚠️ ПРАВИЛА ДЛЯ АГЕНТОВ

1. **Не спрашивай токены у пользователя** — бери с сервера из `etl/.env` или через secretctl
2. **Не говори "не могу подключиться"** — если нужна информация, вызови API или SSH
3. **Нет данных в БД** — это нормально, иди в API источника
4. **Direct API / Metrika хранят историю за годы** — запрашивай нужный период напрямую
5. **Ошибка API** — логируй, пробуй retry, только потом сообщай пользователю
6. **Новый скрипт на сервере** — сохраняй в `/opt/aidacamp-tools/`, не в `/tmp/`
7. **Запрет на галлюцинации — НЕ СРЕЗАЙ УГЛЫ**

   Если задача требует актуальных данных из внешнего источника (сайт, API, файл, сервер) — **иди за данными**. Не используй:
   - информацию из контекста разговора как замену реальным данным
   - предположения вместо фактических значений
   - «помню что было» вместо свежих данных

   **Правило трёх шагов:**
   - Есть инструмент для получения данных → **вызови инструмент**
   - Нет инструмента, но есть SSH/browser_agent → **иди через них**
   - Ни того ни другого → **задай уточняющий вопрос пользователю**

   ❌ НЕЛЬЗЯ: «Сайт aidacamp.ru показывает X» (без реального scrape)
   ❌ НЕЛЬЗЯ: «Судя по нашему разговору, там написано Y»
   ✅ НУЖНО: вызвать `browser_agent(action="scrape", url="...")` и цитировать результат
   ✅ НУЖНО: если данных нет — сказать «Мне нужно [что именно] — уточни или я схожу проверю»
