# RecyTech Shop V2 · Serveur local

Le démarrage local avec `npm start` reste distinct du service HTTPS décrit en fin de document. La boutique et l’administration connectées utilisent une base SQLite indépendante. Utiliser des coordonnées fictives. Cette version écoute exclusivement sur la boucle locale et ne contacte aucun prestataire de paiement ou d’e-mail. Les images de meilleure définition peuvent être chargées depuis le shop. Le mode statique du dossier front reste indépendant.

## Démarrage

Depuis le dossier backend avec Node 24, dans Bash. La première commande de configuration initialise la base si nécessaire. Elle remplace le mot de passe local et révoque les sessions admin précédentes. Choisir un mot de passe dédié de 14 à 256 caractères.

```bash
read -rs -p "Mot de passe admin local " password
printf '%s' "$password" | node account.cjs
unset password
npm start
```

- [Boutique connectée](http://127.0.0.1:4174/)
- [Commandes et stock](http://127.0.0.1:4174/admin)
- [Catalogue public](http://127.0.0.1:4174/api/products)

Aucun mot de passe prédéfini. Le démarrage de la boutique seule fonctionne sans compte. Le serveur utilise node:sqlite, sans installation de dépendances de production. Le dossier data, ignoré par Git, contient sandbox.sqlite et ses journaux. Les données de démonstration sont insérées uniquement à la création de cette base.

## Parcours de vérification

1. Passer une commande et recharger le suivi. La session client dure 24 heures. Le numéro de commande seul ne permet pas de consulter une commande.
2. Ouvrir l’administration dans une autre fenêtre et retrouver la commande. Simuler un échec de carte puis recharger le suivi client pour choisir un autre moyen de paiement. Le changement garde la même référence et les mêmes exemplaires.
3. Confirmer le règlement dans l’administration puis commencer la préparation. Les coordonnées et l’annulation sont alors verrouillées côté serveur. Pour les espèces, la remise finale exige un encaissement confirmé.
4. Vérifier les colis, les messages locaux et le SAV. Les demandes de récupération sont enregistrées localement. Pour simuler la réception du lien dans un autre navigateur, utiliser la commande ci-dessous en remplaçant la référence. Le lien est un secret à usage unique valable quinze minutes. Son utilisation transfère l’accès à cette seule commande et révoque l’accès de l’ancienne session.

```bash
node account.cjs link RT-XXXXXXXX
```

## Catalogue connecté

Dans [Produits](http://127.0.0.1:4174/admin#produits), créez une fiche avec son adresse permanente, sa catégorie, son poids hors emballage et un prix en CHF par configuration. La première configuration donne le poids par défaut. Les autres peuvent avoir leur propre poids. Les codes et les adresses acceptent les minuscules sans accent, les chiffres et les tirets. Une nouvelle fiche est en brouillon par défaut.

Dans **Stock**, ajoutez un exemplaire par appareil à la configuration correspondante. Cochez ensuite **Publier dans la boutique** dans la fiche et enregistrez. Rechargez la boutique pour voir les changements. Une fiche publiée sans stock reste consultable par lien direct. Un brouillon est exclu du catalogue public et de la commande. Retirer un composant de la publication masque aussi son pack.

Dans [Stock](http://127.0.0.1:4174/admin#stock), recherchez un produit, une configuration, un identifiant ou une référence de commande. **Ajouter un lot** accepte jusqu’à 100 numéros de série, un par ligne, pour une même configuration. Un doublon annule tout le lot. Pour un appareil sans numéro, utilisez **Ajouter un exemplaire** et cochez **Sans numéro de série**.

Ouvrez **Exemplaires** pour bloquer temporairement un appareil ou le débloquer. Le stock disponible est recalculé pour la boutique et les packs concernés. Une attribution active à une commande interdit ces deux actions, même si la page était ouverte avant la réservation.

Les identifiants et catégories restent fixes. On peut ajouter des configurations et modifier les libellés et les prix. Les commandes existantes conservent leurs données d’achat. Si une autre personne modifie la fiche ou le prix entre-temps, actualisez avant de reprendre la modification.

## Sauvegarde et tests

```bash
node backup.cjs
cd ../front
npm ci --ignore-scripts
npx playwright install chromium
npm test
cd ../backend
npm ci --ignore-scripts
npm test
```

La sauvegarde crée un fichier distinct et vérifie l’intégrité SQLite et les clés étrangères. Elle contient des données privées. Les tests utilisent des bases temporaires et vérifient notamment la réouverture d’une copie, la concurrence entre deux connexions, les prix, les droits d’accès et le parcours navigateur. CHROMIUM_PATH permet de sélectionner un navigateur déjà installé.

## Limites du serveur local avant publication

- L’admin connectée couvre commandes, paiements locaux, suivi, SAV, messages, gestion des exemplaires et prix. Les nouveaux produits utilisent le logo en attendant la gestion des photos. La création de packs, les promotions éditables, les documents, les ventes manuelles, les statistiques et les rôles restent dans la maquette. Les listes connectées sont limitées aux 100 dernières commandes de leur périmètre.
- La réservation part de la création de la commande et dure une heure pour les paiements en ligne ou sept jours par virement. Les espèces au retrait restent réservées jusqu’à remise ou annulation. Le supplément câble est appliqué une fois par ligne. Les paramètres d’emballage restent ceux du prototype.
- Aucun débit, remboursement ou envoi de message externe. Les confirmations manuelles de carte et bitcoin sont exclusivement destinées au test. Avant ouverture, remplacer ces commandes par les notifications vérifiées des prestataires, traiter les résultats incertains et rapprocher les paiements tardifs.
- Le serveur HTTP local utilise des cookies HttpOnly et SameSite Strict. Prévoir HTTPS, des cookies Secure, une limitation des tentatives adaptée à la production, les permissions par rôle et les politiques de sauvegarde et de conservation avant toute exposition.
- Les deux chemins publics de la landing sont testés sur le catalogue fictif. Vérifier les identifiants, les anciennes URL, les catégories, les options et les médias sur une copie de migration avant bascule. Aucun import historique ni déploiement automatique.

## Répétition de migration hors ligne

Depuis le dossier backend, lancer `node stage-legacy.cjs /chemin/prive/copie.db` sur une sauvegarde SQLite vérifiée, hors du dépôt. Chaque exécution crée un nouveau dossier privé `rehearsal-*` à côté de la copie. Conserver la sauvegarde originale. Le fichier `stage.sqlite` est une étape intermédiaire réservée au contrôle local.

Les produits sont des brouillons. Les poids à zéro restent à renseigner. Les quantités, identifiants matériels, options et chemins des images restent dans les tables de préparation. Aucune unité vendable n’est créée. Les options de câble restent dans les données sources pour éviter de doubler le stock. Les références, statuts, montants et lignes historiques restent dans `legacy_orders` et `legacy_lines`, sans paiement, réservation ou envoi. Les coordonnées, métadonnées de commande, fiches originales, identités admin sans mot de passe, traces des envois et réglages sélectionnés sont archivés dans `legacy_records`. Cette base contient donc des données privées. Les sessions et identifiants SMTP sont exclus. Les promotions en pourcentage sont converties avec leurs utilisations passées. La boutique connectée interroge SQLite pour chaque code saisi. Les documents externes nécessitent une copie séparée.

Placer les images originales dans `medias/` à côté de la sauvegarde. Les photos référencées sont intégrées à SQLite et accessibles via la boutique uniquement après publication du produit. Les images manquantes se repèrent dans `legacy_media` par un contenu nul. Le fichier local facultatif `poids.json` associe un ID produit ou une clé `ID:index` (index à partir de zéro) aux champs `slug`, `g` (grammes), `n` (précision), `url` (source) et éventuellement `selection` (tableau des options d’origine). Consulter `legacy_issues` et contrôler physiquement les unités bloquées avant toute activation.

Vérifier avant toute activation les quantités manquantes, les numéros de série, les poids, les suppléments de câble, les libellés trop longs et les lignes historiques sans correspondance. Le script vérifie les clés étrangères, l’intégrité SQLite, les nombres de produits, commandes et lignes ainsi que la somme des montants en centimes, tous statuts confondus.

## Candidat V2 derrière un proxy HTTPS

Ce service reste à valider sur le serveur. Le workflow catalogue ne l’installe pas.

Sur une nouvelle sauvegarde hors dépôt, avec les médias et les poids à jour, lancer depuis backend les commandes suivantes.

```bash
umask 077
npm ci --ignore-scripts
npm run build
node stage-legacy.cjs /chemin/prive/copie.db --staff --resume-stock
```

- `--staff` reprend les comptes admin et superadmin avec leurs vérificateurs de mot de passe. Protéger la copie comme la base originale. Les sessions restent exclues. Le premier accès convertit le vérificateur de l’ancien format.
- `--resume-stock` réactive les seules fiches précédemment publiées. Les variantes sans quantité individuelle partagent le solde. Les identifiants PROV signalent des unités provisoires. Les options de câble reprennent le prix par appareil et le stock commun. Un poids nul empêche l’expédition. Dans Stock, corriger les écarts avant de les marquer comme vérifiés avec un compte superadmin. La note de vérification ne change aucune quantité.
- Les commandes historiques sont consultables en lecture seule. Terminer ou transférer les dossiers encore ouverts avant le retrait de l’ancien système. Les sessions de paiement en cours et les anciens liens de suivi nécessitent une continuité de service.

Pour le service, utiliser `node connected.cjs` avec une base neuve issue de la dernière sauvegarde et des variables injectées par le serveur. Ne jamais placer ces valeurs dans le dépôt. Utiliser des adresses fictives et un serveur SMTP de capture en test.

| Variable | Usage |
| --- | --- |
| SHOP_DB | Chemin absolu du fichier SQLite migré |
| SHOP_ORIGIN | Origine HTTPS sans barre finale, transmise dans Host par le proxy |
| SHOP_PORT | Port local, 4175 par défaut |
| SHOP_MODE | test ou live |
| STRIPE_SECRET_KEY | Clé Stripe du mode retenu |
| STRIPE_V2_WEBHOOK_SECRET | Secret propre à la destination POST /api/stripe/webhook pour checkout.session.completed |
| SMTP_HOST, SMTP_PORT, SMTP_SECURE | Connexion SMTP avec TLS, valeur true pour TLS implicite |
| SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_EMAIL | Identifiants et expéditeur du service |

Avant bascule, vérifier le retour de Stripe Checkout et la signature du webhook avec une commande de test. Vérifier la réception des messages, la récupération d’accès, les droits des comptes et la restauration des sauvegardes. Une signature invalide est refusée. Les écarts de montant et les paiements tardifs apparaissent dans le tableau de bord. Surveiller les messages non remis dans delivery, notamment après huit tentatives. Une interruption après acceptation SMTP peut créer un doublon.

Le mode externe propose carte, virement et espèces au retrait. Bitcoin dépend de SWISS_BITCOIN_PAY_API_KEY et SWISS_BITCOIN_PAY_WEBHOOK_SECRET. Le prestataire reçoit le chemin `/api/bitcoin/webhook` à la création de la facture. Les remboursements automatiques, la gestion des comptes, les documents et plusieurs fonctions de l’ancienne administration restent à raccorder. L’installation exige une validation serveur distincte. Prévoir une fenêtre sans écritures, une sauvegarde finale, la vérification des volumes et du proxy, puis une réouverture surveillée. En cas de retour arrière après de nouvelles ventes, rapprocher les écritures des deux bases avant la reprise.

### Bascule unique de shop.recytech.me

Le programme `install-v2.py` est spécifique à l’installation existante de shopsite. Son utilisation en tant que recytech sur la version vérifiée crée une destination Stripe réelle, sauvegarde le lanceur, suspend les ventes, copie la base historique, installe la V2 et redémarre le service. Les contrôles de volumes sont ceux de la répétition. Toute nouvelle vente impose de refaire le contrôle et de revoir ces valeurs. Les écritures restent fermées jusqu’à la création du fichier OPEN après les vérifications publiques.

Le répertoire privé storage/v2-* contient la base V2, la sauvegarde, le lanceur d’origine et des secrets. Ne pas publier ce répertoire. Sauvegarder la nouvelle base avec l’API de sauvegarde SQLite. Avant OPEN, le script tente un retour automatique en cas d’erreur. Après OPEN, ne jamais remettre en ligne l’ancienne base sans rapprocher les nouvelles ventes.

L’entrée /admin sert l’administration V2. Les documents et les anciens dossiers restent accessibles par le serveur historique avec sa propre session. Les modifications de ces dossiers ne changent pas la copie historique V2. Les anciens paniers et sessions ne sont pas repris. Les routes de paiement historiques ne permettent pas de nouvelle vente. La destination Stripe historique reste en place.

### Messagerie de production

Dans Paramètres → Messagerie, seuls les superadmins peuvent tester et modifier le relais SMTP public. Le test ouvre une connexion TLS ou STARTTLS et vérifie l’authentification sans envoyer de message. Un changement de serveur, de port, de protocole ou d’identifiant demande de ressaisir le mot de passe. La vérification ne garantit pas que le fournisseur accepte l’adresse d’expédition.

Le service utilise les paramètres SMTP de `settings.json` jusqu’au premier enregistrement. Il applique ensuite immédiatement les valeurs de `smtp.json`, dans le même répertoire privé, y compris au redémarrage. Ce fichier contient le secret SMTP en clair avec les permissions 0600. Protéger ses sauvegardes comme celles de `settings.json`. Le serveur ne renvoie jamais le mot de passe à l’interface. Les modèles et préférences de notification restent dans SQLite.

### Documents

Les PDF imprimables et les pièces jointes utilisent le même rendu dans `paper.cjs`. Les fichiers de `backend/fonts` sont les versions statiques de DM Sans 400 et Bricolage Grotesque 800 issues des polices de la boutique. Les licences OFL correspondantes sont dans `front/assets`.
