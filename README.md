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

<details>
<summary>Archive du déploiement hybride antérieur à la V2</summary>

## Catalogue en production

Le workflow CI teste le catalogue contre la version archivée de la boutique avec une base en mémoire. Sur un push modifiant les sources du catalogue ou une exécution manuelle depuis main, il transfère uniquement la vue d’accueil et les ressources versionnées. La vue reçoit les données publiées par le serveur existant. Les fiches, sessions, paniers, paiements, documents et accès admin restent gérés par ce serveur. Les bases SQLite locales ne sont jamais envoyées.

Le script de promotion sauvegarde l’ancienne vue dans le répertoire privé voisin `shopsite.catalogue-backups`. Il remplace la vue par renommage atomique, redémarre le service et vérifie le site public. En cas d’échec il restaure la vue précédente et redémarre le service. Conserver les anciens répertoires de ressources pour le retour arrière. Une modification manuelle inconnue de la vue bloque la promotion.

### Accès de publication

La variable GitHub `CATALOGUE_ENABLED` doit valoir `true`. La clé privée dédiée est dans `CATALOGUE_SSH_KEY`. Le serveur utilise un compte système `rtcatalogue` dont la clé publique impose une commande avec `restrict`. Le récepteur appartient à root, s’exécute sous `recytech` et accepte seulement les ressources prévues et la vue approuvée. Le modèle EJS installé contient le marqueur `RELEASE_ID`. Toute modification de cette vue, des symboles ou de la structure HTML du catalogue nécessite une nouvelle validation et installation du modèle sur le serveur.

Pour couper la publication, passer la variable à `false` et révoquer la clé dédiée dans `/var/lib/rtcatalogue/.ssh/authorized_keys`. Les fichiers du récepteur se trouvent dans `/usr/local/lib/recytech-catalogue`. Les permissions de lancement du récepteur et du redémarrage de shopsite sont dans `/etc/sudoers.d/recytech-catalogue`.

</details>
