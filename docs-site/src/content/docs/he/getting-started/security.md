---
title: אבטחה
description: TLS עם reverse proxy, אימות דו־שלבי והמפתח שלו, ומה עושים כשננעלים בחוץ.
sidebar: { order: 6 }
sources: [public:docs-site/src/content/docs/getting-started/security.md, public:docs/quickstart.md, public:docker-compose.yml, closed:docs/areas/platform/auth.md]
verified: v13.0.0
---

## לשים אותה באינטרנט

לעולם אל תפרסמו את פורט 3000 ישירות. HTTP רגיל שולח סיסמאות, את עוגיית ההתחברות וקודי אימות בגלוי. שימו לפניה reverse proxy שמסיים TLS:

1. שנו את מיפוי הפורט ל־`127.0.0.1:3000:3000` (`-p 127.0.0.1:3000:3000` עם `docker run`).
2. כוונו את ה־proxy אליו. עם [Caddy](https://caddyserver.com/) אלה שתי שורות:

   ```
   goaldy.example.com {
       reverse_proxy localhost:3000
   }
   ```

3. השאירו `NODE_ENV=production`, שהתמונה כבר מגדירה. זה הופך את עוגיית ההתחברות ל־HTTPS בלבד.

Goaldy שולחת כותרות אבטחה משלה. ה־proxy הוא החלק היחיד שמגיע מכם.

## אימות דו־שלבי

אימות דו־שלבי צריך מפתח שמצפין את הסודות שלו. בלעדיו, הפעלת אימות דו־שלבי נדחית ולא נשמרת בגלוי. צרו מפתח של 32 בתים:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

- עם `docker run`: הוסיפו `-e MFA_ENCRYPTION_KEY=...` לפקודת ההתקנה.
- עם Compose: הגדירו `MFA_ENCRYPTION_KEY` ב־`.env`; ‏`docker-compose.yml` כבר מעביר אותו.

אחר כך כל חבר מפעיל אותו בהגדרות › התחברות ואבטחה: סורקים את הקוד, מאשרים קוד אחד, ושומרים את 10 קודי השחזור, שמוצגים פעם אחת.

## ננעלתם בחוץ

- בקשו מחבר מחובר אחר לאפס לכם את הסיסמה בהגדרות › חברי משק הבית.
- כשיש רק חבר אחד, הגדירו `GOALDY_RESET_PASSWORD=<new password>` בסביבה והפעילו מחדש. הוא מוחל פעם אחת לכל ערך. הסירו אותו אחר כך.
- כששליחת דואר מוגדרת (הגדרות › שליחת דואר), מסך ההתחברות מציע "שכחת סיסמה?".
