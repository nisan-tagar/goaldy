---
title: שכבת הדפדפן
description: לבנות את שכבת הדפדפן לתוסף שצריך דפדפן.
sidebar: { order: 8 }
sources: [public:docs-site/src/content/docs/getting-started/browser-layer.md, public:docs/plugins/install.md, public:docker-compose.browser.yml, public:browser/Dockerfile]
verified: v13.0.0
---

לחלק מהספקים אין API, ולכן התוסף שלהם מפעיל דפדפן. Goaldy לא מפרסמת תמונה עם דפדפן: אתם בונים שכבה עם Chromium על תמונת המארח שפורסמה. היא דורשת ש[מארח התוספים](../plugin-host/) יהיה מופעל.

## לבנות

הורידו את [`docker-compose.browser.yml`](https://github.com/nisan-tagar/goaldy/blob/main/docker-compose.browser.yml) ואת התיקייה [`browser/`](https://github.com/nisan-tagar/goaldy/tree/main/browser) (‏`Dockerfile`,‏ `policy.json`) ליד `docker-compose.yml`. הוסיפו שורה אחת ל־`.env`:

```
COMPOSE_FILE=docker-compose.yml:docker-compose.browser.yml
```

בנו והפעילו:

```bash
docker compose -f docker-compose.yml pull plugin-host   # the released host
docker compose build --no-cache plugin-host             # the browser on it
docker compose up -d plugin-host
```

## אחרי כל עדכון

הריצו את אותן שלוש פקודות. `docker compose pull` משאיר את התמונה המקומית הזאת כמו שהיא, ו־`--no-cache` לוקח את ה־Chromium העדכני של Debian. הגדרות האבטחה של המארח נשארות אלה של `docker-compose.yml`.
