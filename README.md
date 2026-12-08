# Ma Lunii

PWA pour gérer une Lunii (Fabrique à Histoires **V1/V2**) depuis le navigateur, sans compte Lunii :

- **Ma Lunii** : connexion par USB (File System Access API), liste des histoires, ordre par glisser-déposer (`.pi`), installation, suppression (maintenir le bouton), export `.zip`.
- **Arbre** : chaque histoire en graphe (écrans, menus, suites) avec les images de l’écran et l’écoute de chaque son.
- **Atelier** : éditeur d’histoires : pictos/émojis/photo avec aperçu 16 niveaux de gris, enregistrement au micro, import d’images et de sons, menus à la molette, simulateur de Lunii, annuler/rétablir, sauvegarde automatique (IndexedDB).
- **Bibliothèque** : stock d’histoires sur Cloudflare Workers KV (gratuit, sans carte bancaire : 1 Go), protégé par un code.

- **Découvrir** : livres audio gratuits lus par des voix humaines (LibriVox, domaine public), téléchargés **en local uniquement** et convertis en histoire Lunii. Le catalogue (liens, provenance, voix, tailles) est sauvegardé en ligne.

Format d’échange : archives `.zip` STUdio (`story.json` + `assets/`).

## Images générées

Les règles sont dans [`config/images.json`](config/images.json) : noir et blanc strict, 320 × 240 compatible Lunii, un picto schématique choisi d’après les mots du titre de l’épisode (liste `motsCles`, modifiable), titre court en gras. Le bouton « Refaire les images » d’un livre téléchargé applique les règles en vigueur.

Catalogue intégré : `node scripts/build-catalog.mjs` régénère `src/catalog/seed.json` depuis archive.org et LibriVox.

## Navigateur

L’accès à la Lunii nécessite **Chrome, Edge ou Brave sur ordinateur**. Branche la Lunii, clique sur « Connecter », choisis la racine du lecteur `LUNII` et autorise la modification. Avec « Autoriser à chaque visite », elle est détectée toute seule au rebranchement.

> Fais une copie du lecteur avant la première écriture (`cp -a /media/$USER/LUNII ~/lunii-backup`).

## Éjecter la Lunii

Un navigateur ne peut pas démonter un lecteur, et débrancher la Lunii sans l’éjecter abîme sa mémoire (système de fichiers FAT). L’assistant local `helper/lunii-helper.mjs` le fait pour l’app : le bouton **Éjecter** de « Ma Lunii » l’appelle (`sync`, `udisksctl unmount`, puis coupure du port USB). Il n’écoute que sur `127.0.0.1:47321` et ne répond qu’aux origines de l’app.

```bash
npm run helper:install   # service utilisateur systemd, démarré avec la session
npm run helper           # ou ponctuellement, au premier plan
```

## Développement

```bash
npm install
printf 'ACCESS_CODE=mon-code\n' > .dev.vars
npm run worker:dev   # API + KV local sur :8787
npm run dev          # app sur :5173, /api proxifié vers le Worker
```

Test d’aller-retour sur une **copie** d’une Lunii (lecture, réinstallation, relecture, suppression) :

```bash
cp -a /media/$USER/LUNII /tmp/lunii-copy
LUNII_COPY=/tmp/lunii-copy npm test
```

## Déploiement (Cloudflare Workers + KV)

En ligne : https://my-lunii.marseille-tech.workers.dev

Une seule fois :

```bash
npx wrangler login
npx wrangler kv namespace create my-lunii-library   # id à reporter dans wrangler.jsonc
npx wrangler secret put ACCESS_CODE     # 8 caractères ou plus
npm run deploy
```

Ensuite `npm run deploy` après chaque changement, ou le workflow GitHub « Déploiement Cloudflare » lancé à la main (secrets `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID` à ajouter dans le dépôt).

Limites du plan gratuit KV : 1 Go au total, 1 000 écritures par jour (une histoire = une écriture par tranche de 20 Mo).

Sécurité : le Worker sert l’app **uniquement** après saisie du code (cookie HttpOnly signé, 30 jours) ; l’API accepte le même jeton en `Bearer`. Les tentatives de connexion sont limitées (8/min/IP). Changer `ACCESS_CODE` invalide toutes les sessions.

## Format Lunii V2 (rappel)

`.content/<8 derniers hex de l’UUID>/` : `ni` (nœuds, en clair), `li`/`ri`/`si` (index), `rf/000/*` (BMP 320×240 4 bits RLE), `sf/000/*` (MP3 44,1 kHz mono), `bt` (clé propre à l’appareil). Les 512 premiers octets de chaque fichier chiffré sont en XXTEA ; `.pi` liste les UUID dans l’ordre d’affichage.
