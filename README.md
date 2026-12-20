# RecyTech Shop V2

Boutique et administration locales en français, avec un backend Node.js et SQLite. La branche `main` exécute les tests sans déployer. La boutique historique est conservée dans `legacy-shop-2`. La première archive reste dans `legacy-shop`.

## Démarrage local

Utiliser Node.js 24. Depuis la racine, lancer `npm start` puis ouvrir [la boutique](http://127.0.0.1:4174/). La première ouverture initialise des données fictives. Pour configurer un mot de passe admin local, suivre le [guide backend](backend/README.md). Aucun prestataire de paiement ou d’e-mail n’est appelé.

## Tests

```sh
npm ci --prefix front --ignore-scripts
(cd front && npx playwright install chromium)
npm test
```

## Repères

- [Serveur connecté, stock, sauvegardes et migration hors ligne](backend/README.md)
- [Prévisualisation statique indépendante](front/README.md)
- [Audit de la maquette](front/AUDIT.md)
- [Cadrage initial](docs/shop-v2.md)

Les sauvegardes, données personnelles, photos importées et secrets restent hors du dépôt. La migration produit une base de contrôle séparée. L’ouverture de la boutique au public nécessite encore la validation du stock et des parcours de paiement, de livraison et d’accès.
