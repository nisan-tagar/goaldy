---
title: מארח התוספים
description: להפעיל ולכבות את מארח התוספים, תיקיית התוספים והמגבלות שלו.
sidebar: { order: 7 }
sources: [public:docs-site/src/content/docs/getting-started/plugin-host.md, public:docs/plugins/install.md, public:docker-compose.yml]
verified: v13.0.0
---

תוספים רצים בקונטיינר שני, מארח התוספים, ליד Goaldy ולעולם לא בתוכה. הוא כבוי עד שמפעילים אותו. הוא דורש את [ההתקנה עם Compose](../install/#עם-compose).

## להפעיל

בתיקייה שמחזיקה את `docker-compose.yml` (תיקייה משלו, לא שכפול של המאגר):

```bash
openssl rand -hex 32            # prints a key
mkdir plugins && chmod 755 plugins
```

הוסיפו שתי שורות ל־`.env` ליד `docker-compose.yml`, עם המפתח בשנייה:

```
COMPOSE_PROFILES=plugins
GOALDY_PLUGIN_HOST_KEY=<the key>
```

ואז:

```bash
docker compose up -d
```

Goaldy עולה מחדש עם המפתח ומארח התוספים מתחיל לרוץ. כשהפרופיל ב־`.env`, כל פקודה רגילה (`pull`,‏ `up`,‏ `restart`,‏ `down`) כוללת את המארח.

## תיקיית התוספים

היא חייבת להיות שלכם, ורק אתם יכולים לכתוב בה. המארח מסרב לתיקייה:

- שאחרים יכולים לכתוב בה (‏umask ‏`002` יוצר כזאת);
- שהוא לא יכול לקרוא את התוכן שלה (`077`);
- ש־root הוא הבעלים שלה, כמו ש־Docker יוצר כשהתיקייה חסרה. בתור root על השרת: `chown 1000:1000 plugins` (כל משתמש חוץ מ־root).

:::caution
Docker במצב rootless,‏ Podman ו־userns-remap לא נתמכים. התיקייה נראית למארח כשייכת ל־root, והוא מסרב לה.
:::

הגרסה הראשונה עם תוספים משנה את מבנה מסד הנתונים: ההפעלה הראשונה שלה פותחת את `/recovery`. בחרו לשמור הכול ([מסך השחזור](../upgrades/#מסך-השחזור)).

## מגבלות

הקונטיינר של המארח מוגבל ל־1536 MiB ול־512 תהליכים, ומשימה אחת (התוסף והדפדפן שלו יחד) למגבלת הקונטיינר פחות 384 MiB. כדי לשנות אותן, ב־`.env`:

```
GOALDY_PLUGIN_HOST_MEMORY=2g        # a size
GOALDY_PLUGIN_HOST_PIDS=512         # a whole number
GOALDY_PLUGIN_JOB_MEMORY=1600m      # at least 128m, and 128m below the host's
```

כל סוג ערך אחר שובר כל פקודת `docker compose`.

## לכבות

1. הסירו כל תוסף בהגדרות › תוספים, כדי שהסנכרונים המתוזמנים שלו ייפסקו.
2. `docker compose rm -sf plugin-host`.
3. ב־`.env`, רוקנו את `GOALDY_PLUGIN_HOST_KEY` ומחקו את `COMPOSE_PROFILES=plugins`.
4. `docker compose up -d`: ‏Goaldy עולה מחדש בלי המפתח וסוגרת את ה־socket.

התקנת תוספים ומה הם יכולים להשיג: [תוספים](../../plugins/) (באנגלית).
