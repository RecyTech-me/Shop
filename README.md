# RecyTech Shop V2

Boutique et administration locales en français, avec un backend Node.js et SQLite. La [publication automatique de la V2](production/v2/README.md) suit les validations de la branche `main`. La boutique historique est conservée dans `legacy-shop-2`. La première archive reste dans `legacy-shop`.

## Démarrage local

Utiliser Node.js 24. Depuis la racine, lancer `npm start` puis ouvrir [la boutique](http://127.0.0.1:4174/). La première ouverture initialise des données fictives. Pour configurer un mot de passe admin local, suivre le [guide backend](backend/README.md). Aucun prestataire de paiement ou d’e-mail n’est appelé.

## Tests

```sh
npm ci --prefix front --ignore-scripts
npm ci --prefix backend --ignore-scripts
(cd front && npx playwright install chromium)
npm test
```

Pour une modification locale, choisir le contrôle pertinent depuis la racine.

| Commande | Portée |
| --- | --- |
| `npm test -- orders` | Maquette des commandes. Remplacer `orders` par le nom d’un autre fichier `front/tests/admin/test-*.cjs` sans préfixe ni extension. |
| `npm test -- backend` | SQLite, API, interface connectée et migrations |
| `npm test -- browser` | Cinq largeurs d’écran, sécurité et cas limites |
| `npm test -- admin` | Toutes les suites de la maquette admin |
| `npm test` | Tous les groupes en une seule compilation locale |

Pour une modification des commandes connectées, exécuter le groupe backend. Éviter de lancer plusieurs commandes de test simultanément dans la même copie du projet car elles écrivent dans `front/dist`. GitHub Actions utilise trois environnements isolés et exige le succès des trois groupes, des audits et des contrôles de publication.

## Repères

- [Serveur connecté, stock, sauvegardes et migration hors ligne](backend/README.md)
- [Prévisualisation statique indépendante](front/README.md)
- [Audit de la maquette](front/AUDIT.md)
- [Cadrage initial](docs/shop-v2.md)

Les sauvegardes, données personnelles, photos importées et secrets restent hors du dépôt. La migration produit une base de contrôle séparée.
