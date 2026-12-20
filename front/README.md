# RecyTech Shop V2 · Front

Deux entrées statiques avec données fictives. Utiliser uniquement des coordonnées de test. Le serveur écoute sur la boucle locale. Les photos ont une copie locale et peuvent être améliorées par téléchargement des originaux du shop. Aucun paiement ni envoi de courriel réel.

Depuis ce dossier avec Node 22.23.4, sans installation pour la prévisualisation

```sh
node build.cjs --portable
node serve.cjs
```

- [Boutique](http://127.0.0.1:4173/) et [administration](http://127.0.0.1:4173/admin)
- Pour une revue hors serveur, ouvrir dist/index-portable.html ou dist/admin-portable.html. Chaque fichier contient ses styles, scripts, polices et images de secours.
- npm start reconstruit la version serveur seule. npm run build produit aussi les fichiers autonomes.

## Organisation

Modifier shop/ et admin/ pour les écrans, shared/ pour les contrôles, styles et calculs communs, assets/ pour les ressources. Le script build.cjs assemble les vues, vérifie les identifiants statiques et la syntaxe JavaScript. Le dossier dist/ est généré et ignoré par Git. Les maquettes historiques ne sont pas nécessaires au build.

Le panier utilise sessionStorage quand le navigateur l'autorise. Les commandes client sont en mémoire jusqu'au rechargement. L'administration dispose de ses propres exemples indépendants. Voir [AUDIT.md](AUDIT.md) pour le périmètre avant intégration.

## Vérification

```sh
npm install
npx playwright install chromium
npm test
```

Pour utiliser un Chromium déjà installé, définir CHROMIUM_PATH vers son exécutable. Le bac à sable Chromium doit être disponible. Les tests utilisent des données fictives et bloquent les images distantes dans les parcours navigateur. Le banc de régression génère ses pages temporaires à partir de la version assemblée.
