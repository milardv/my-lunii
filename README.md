# Ma Lunii

PWA pour gérer une Lunii (Fabrique à Histoires **V1/V2**) depuis le navigateur, sans compte Lunii :

- **Ma Lunii** : connexion par USB (File System Access API), liste des histoires, ordre par glisser-déposer (`.pi`), installation, suppression (maintenir le bouton), export `.zip`.
- **Arbre** : chaque histoire en graphe (écrans, menus, suites) avec les images de l’écran et l’écoute de chaque son.
- **Atelier** : éditeur d’histoires : pictos/émojis/photo avec aperçu 16 niveaux de gris, enregistrement au micro, import d’images et de sons, menus à la molette, simulateur de Lunii, annuler/rétablir, sauvegarde automatique (IndexedDB).
- **Bibliothèque** : stock d’histoires sur Cloudflare R2, protégé par un code.

Format d’échange : archives `.zip` STUdio (`story.json` + `assets/`).

## Navigateur

L’accès à la Lunii nécessite **Chrome, Edge ou Brave sur ordinateur**. Branche la Lunii, clique sur « Connecter », choisis la racine du lecteur `LUNII` et autorise la modification. Avec « Autoriser à chaque visite », elle est détectée toute seule au rebranchement.

> Fais une copie du lecteur avant la première écriture (`cp -a /media/$USER/LUNII ~/lunii-backup`).

## Développement

```bash
npm install
printf 'ACCESS_CODE=mon-code\n' > .dev.vars
npm run worker:dev   # API + R2 local sur :8787
npm run dev          # app sur :5173, /api proxifié vers le Worker
```

Test d’aller-retour sur une **copie** d’une Lunii (lecture, réinstallation, relecture, suppression) :

```bash
cp -a /media/$USER/LUNII /tmp/lunii-copy
LUNII_COPY=/tmp/lunii-copy npm test
```

## Déploiement (Cloudflare Workers + R2)

Une seule fois :

```bash
npx wrangler login
npx wrangler r2 bucket create my-lunii-library
npx wrangler secret put ACCESS_CODE     # 8 caractères ou plus
npm run deploy
```

Ensuite, chaque push sur `main` redéploie via GitHub Actions (secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` à ajouter dans le dépôt).

Sécurité : le Worker sert l’app **uniquement** après saisie du code (cookie HttpOnly signé, 30 jours) ; l’API accepte le même jeton en `Bearer`. Les tentatives de connexion sont limitées (8/min/IP). Changer `ACCESS_CODE` invalide toutes les sessions.

## Format Lunii V2 (rappel)

`.content/<8 derniers hex de l’UUID>/` : `ni` (nœuds, en clair), `li`/`ri`/`si` (index), `rf/000/*` (BMP 320×240 4 bits RLE), `sf/000/*` (MP3 44,1 kHz mono), `bt` (clé propre à l’appareil). Les 512 premiers octets de chaque fichier chiffré sont en XXTEA ; `.pi` liste les UUID dans l’ordre d’affichage.
