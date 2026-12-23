---
title: התקנה
description: להריץ את Goaldy בפקודת docker run אחת או עם Compose, ולדעת איפה הנתונים נשמרים.
sidebar: { order: 1 }
sources: [public:docs-site/src/content/docs/getting-started/install.md, public:docs/quickstart.md, public:docker-compose.yml, public:README.md]
verified: v13.0.0
---

Goaldy היא קונטיינר אחד שמחזיק קובץ SQLite אחד. צריך Docker על מחשב נייד, NAS או שרת קטן.

## פקודה אחת

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

פתחו את `http://localhost:3000/setup` והזינו את האסימון שהפקודה השנייה מדפיסה. משם ל[הפעלה ראשונה](../first-boot/).

## עם Compose

[`docker-compose.yml`](https://github.com/nisan-tagar/goaldy/blob/main/docker-compose.yml) הוא אותו קונטיינר, עם הפורט, ה־volume ומפתח האימות הדו־שלבי (רשות) כתובים בקובץ. שמרו אותו בתיקייה משלו, ליד קובץ `.env` אם יש לכם, ואז:

```bash
docker compose up -d
docker compose logs goaldy | grep -A1 "Setup token"
```

אין צורך לשכפל את המאגר: הקובץ הזה הוא ההורדה היחידה. תוספים ישתמשו בהמשך בתיקיית `plugins/` לידו.

## איפה הנתונים

הפנקס נשמר ב־volume בשם `goaldy-data`, שמחובר ל־`/data`. אפשר למחוק וליצור מחדש את הקונטיינר כמה שרוצים: ה־volume שומר על הפנקס. הגיבויים היומיים נכתבים לאותו volume, אז העתיקו גם עותק אל מחוץ למחשב: [גיבויים](../backups/).

## נעילת גרסה

שתי הפקודות מריצות את `ghcr.io/nisan-tagar/goaldy:latest`. כדי להישאר על גרסה אחת, החליפו את `latest` בתגית מתוך [הגרסאות](https://github.com/nisan-tagar/goaldy/releases). מעבר לגרסה חדשה: [שדרוגים](../upgrades/).

## לפני שהאינטרנט רואה אותה

`3000:3000` מתאים למחשב נייד או לרשת ביתית. אם המחשב נגיש מהאינטרנט, שימו קודם TLS לפניו: [אבטחה](../security/).

:::note[לנסות בלי להתקין]
ההדגמה לקריאה בלבד ב־[goaldy-latest-1.onrender.com](https://goaldy-latest-1.onrender.com) מריצה את אותה תמונה עם פנקס מומצא. התחברו עם `demo@goaldy.app` והסיסמה `demo`. היא נרדמת כשאין בה שימוש, אז הכניסה הראשונה לוקחת כ־40 שניות.
:::
