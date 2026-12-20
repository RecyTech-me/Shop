# Administration des commandes

Ouvrir orders-v1-standalone.html pour explorer neuf commandes fictives. La recherche accepte les noms, les numéros et les adresses e-mail. Les compteurs des filtres suivent la recherche.

Une fiche permet de confirmer chaque étape, de constater un virement ou un encaissement en espèces et d’enregistrer un remboursement intégral déjà effectué en dehors du shop.

Maquette locale sans authentification, base de données, envoi de mail, paiement, remboursement réel ou modification du stock réel. Les données sont réinitialisées au rechargement. Ne saisir que des informations fictives.

Après avoir reconstruit la maquette de suivi, exécuter `node build.cjs` dans ce dossier puis `node test-orders.cjs` avec jsdom 31.0.1 dans le chemin des modules Node.

Le tableau affiche 20 commandes par page. Les boutons Date et Montant inversent le tri. La recherche et les filtres repartent de la première page. En revenant d’une fiche, la liste conserve sa position et le tri choisi. Le filtre Annulées inclut les remboursements à traiter. Une commande peut donc figurer dans les deux compteurs. Les heures sont fictives. Le test de pagination utilise 41 commandes en mémoire.

## Stock

Ouvrir stock-v1-standalone.html ou utiliser le lien Stock de l’administration. Les trois fichiers autonomes sont générés à partir des mêmes sources. Naviguer dans le même onglet pour conserver les modifications entre les commandes et le stock.

Les compteurs de filtres représentent les produits. La liste additionne les quantités de toutes les configurations. Une recherche par numéro ouvre la configuration correspondante. Les quantités disponibles initiales reprennent les valeurs du catalogue fictif. Les appareils réservés, sortis et indisponibles ont été ajoutés séparément. Chaque appareil possède un numéro interne. Le numéro constructeur est demandé sauf s’il est indisponible. Les périphériques sont gérés en quantité. Les composants des packs sont attribués individuellement. Le câble vidéo reste une option sans inventaire dédié.

L’attribution se fait en mémoire pour les commandes de démonstration. La sortie intervient à l’expédition ou lors du retrait effectif. Les délais simulés commencent à l’ouverture de la maquette. Après une heure pour la carte ou sept jours pour le virement, les réservations impayées expirent automatiquement. Il n’y a ni base partagée avec le magasin ni persistance après rechargement.

Dans Produits, créer un produit avec son prix de base, puis ajouter les options depuis sa fiche. À la première option, nommer la configuration de base pour conserver ses exemplaires et son prix. Chaque option supplémentaire démarre sans exemplaire. « Ajouter un groupe » combine chaque valeur avec les configurations existantes. La première valeur reprend leurs exemplaires, leurs identifiants et leurs prix. Vérifier ce choix dans l’aperçu avant de confirmer. Les autres combinaisons sont facultatives, ont un prix individuel et démarrent à zéro exemplaire. « Ajouter une option » permet ensuite d’étendre un groupe. La maquette ne publie rien dans le catalogue.

Tester avec `node test-stock.cjs` et `node test-orders.cjs` après la génération.

### Entrée par lot

Dans la fiche produit, sélectionner une configuration puis « Ajouter au stock ». La maquette accepte 1 à 999 exemplaires par saisie. Coller les numéros par ligne ou depuis un tableur. La quantité augmente si davantage de numéros sont collés. Pour les appareils restants sans numéro constructeur, confirmer la génération des identifiants internes. Un doublon bloque toute la saisie avant la création des exemplaires. Les périphériques restent gérés par quantité.

« Indisponible » est un état manuel motivé qui exclut un appareil des disponibilités. Seuls les appareils libres peuvent être mis de côté. « Remettre en stock » permet de les rendre à nouveau disponibles.

### Historique des mouvements

Le journal identifie les interventions simulées, manuelles et automatiques. Les sorties manuelles demandent un motif. La valeur disponible additionne les prix de vente des exemplaires libres.

Lancer `node test-inventory.cjs` avec Playwright et Chromium après la génération.

## Produits

Ouvrir products-v1-standalone.html. Les fiches, médias locaux, catégories, prix, configurations et packs sont modifiables dans Produits. Stock gère les exemplaires, leurs identifiants et les quantités. Les publications restent fictives. Les photos sélectionnées sont affichées à partir du navigateur, sans téléversement. La quantité disponible d’un pack dépend du composant limitant. Les catégories d’appareils et les périphériques en quantité ont des modes de suivi distincts, fixés à la création.

Une configuration en cours d’utilisation dans un pack doit être retirée de sa composition avant suppression ou archivage. Les exemplaires hors commande peuvent être transférés après vérification. Les commandes historiques conservent leurs prix et références. Les changements n’affectent pas les autres onglets ou le site en production.

Exécuter `node test-products.cjs` pour les scénarios Produits. Les tests DOM simulent la boîte de dialogue et les URL locales des photos. Ils ne vérifient pas la mise en page ni le décodage des fichiers image.

### Photos

Importer des JPEG, PNG ou WebP par sélection ou dépôt. Déplacer les photos entre les lignes ou utiliser les flèches. La première est la principale. Le clic sur une miniature ouvre la prévisualisation et donne accès à l’original d’un fichier importé. Enregistrer la fiche pour conserver les changements dans l’onglet.

Le navigateur produit un aperçu WebP carré de 1 600 px maximum et une miniature de 480 px maximum avec une marge blanche. Le contenu est centré sans agrandissement ni rognage. Le blanc remplit les zones transparentes et les marges, sans détourage des fonds opaques. Les fichiers d’origine restent en mémoire jusqu’au rechargement, à la fermeture ou à leur retrait confirmé.

Avec Playwright et Chromium installés, lancer `node test-photos.cjs`. La variable facultative `CHROMIUM_PATH` permet de sélectionner un autre exécutable Chromium.

## Commandes manuelles

Depuis Commandes, ouvrir « Nouvelle commande ». La recherche accepte le nom du produit, une configuration, le Service Tag ou l’identifiant interne. Un lecteur USB peut valider la saisie avec Entrée. La caméra utilise BarcodeDetector si disponible. La sélection d’un appareil précis est prioritaire sur l’attribution automatique. Les packs consomment les mêmes exemplaires que les articles vendus séparément.

Le prix unitaire saisi est celui de la vente avant remise. Il ne modifie pas le catalogue. La maquette applique les mêmes remises que le panier et utilise les poids des fiches pour la livraison. Les espèces sont proposées sur place ou au retrait. Les paiements sont enregistrés manuellement, sans appel à un prestataire.

La vente sur place suppose le paiement et la remise immédiats. Les coordonnées sont facultatives dans ce cas. Pour le retrait ultérieur ou la livraison, valider la commande réserve les articles. La sortie intervient à la remise ou à l’expédition. Un virement en attente expire après sept jours dans la simulation. Le brouillon reste en mémoire pendant la navigation et peut être abandonné avec « Annuler ». Aucun envoi de mail ou de facture. Les données sont réinitialisées au rechargement.

Après génération, lancer `node test-sale.cjs` avec Playwright et Chromium. Utiliser CAPTURE=1 pour obtenir des captures de contrôle dans /tmp.


## Retours et garanties

Ouvrir Commandes, filtrer par SAV et choisir RT-1001. Une demande porte sur un exemplaire. Pour une commande terminée, « Nouvelle demande » permet aussi de saisir un cas reçu par un autre canal. Le refus est motivé. L’acceptation laisse l’appareil chez le client jusqu’à confirmation de sa réception. Une fois reçu, il reste indisponible et lié au dossier. Après contrôle, choisir la restitution au client, la remise en stock ou une sortie motivée.

Un remboursement partiel ou total peut être prévu après réception. Le plafond tient compte du total payé, des remboursements enregistrés et des montants déjà prévus sur la même commande. Seuls les remboursements effectués hors boutique sont à enregistrer. Une prévision en attente bloque la clôture et apparaît aussi dans le filtre Remboursements. Les mouvements et décisions sont simulés dans l’onglet. Les maquettes client et administration restent indépendantes.

Lancer `node test-support.cjs` avec Playwright et Chromium après génération.

## Codes promo

Ouvrir `promotions-v1-standalone.html` pour gérer les codes. Les données et compteurs sont simulés et réinitialisés au rechargement. Les codes de démonstration sont RECY10 et ECRAN5.

Un seul code par commande, sur toutes les configurations des produits retenus. Le minimum et le plafond de remise portent sur les articles éligibles. La remise de 10 % en espèces ou en bitcoin s’applique ensuite sur le solde de tous les articles. La livraison reste au tarif normal. Les dates sont inclusives et suivent l’heure suisse. Une commande simulée ou une vente manuelle validée consomme une utilisation.

Lancer `node test-promotions.cjs` avec Playwright et Chromium après génération.

## Documents de commande

Dans Commandes, ouvrir RT-1009 et choisir « Facture » ou « Bon de livraison » sous le total. Le bouton « Imprimer / PDF » ouvre le dialogue d’impression du navigateur. La facture utilise l’adresse de facturation si elle est renseignée. Le bon utilise l’adresse de livraison et ne contient aucun prix. Les commandes annulées, expirées ou en échec de paiement ne proposent pas ces documents.

Les aperçus sont calculés à l’ouverture, sans émission comptable, numérotation définitive, archivage ni envoi. Lancer `node test-documents.cjs` après génération.

L’étiquette d’adresse est proposée pour les livraisons avec adresse complète. L’impression utilise le format A6 portrait avec un cadre de découpe. Seul le nom de l’expéditeur est affiché en attendant le raccordement aux paramètres de la boutique. L’étiquette ne contient aucun affranchissement.

## Modèles d’e-mails

Ouvrir `emails-v1-standalone.html` ou choisir E-mails. Sélectionner un modèle, modifier son objet et son message, puis enregistrer. Insérer une variable agit dans le dernier champ actif. Chaque modèle garde son brouillon pendant la navigation. Annuler revient à la version enregistrée et Rétablir le modèle recharge le texte initial dans le brouillon.

Les deux confirmations proposent des exemples de paiement. Les aperçus utilisent des commandes fictives. Les modèles restent en mémoire jusqu’au rechargement. La maquette ne déclenche aucun envoi et ne contient ni coordonnées bancaires ni lien de suivi actif. La réponse SAV reste manuelle.

Lancer `node test-emails.cjs` après génération.

## Correspondance client

Dans Commandes, ouvrir RT-1009 et choisir « Contacter le client » à côté des coordonnées. Le sélecteur propose un message vide et des modèles adaptés au statut de la commande. Les modifications restent propres au message. Les brouillons par modèle sont conservés jusqu’à la fermeture de la fenêtre.

« Simuler l’envoi » ajoute un message à l’historique client de la commande. Les pièces jointes sont des copies visuelles des documents au moment de la simulation. Les notifications de l’équipe restent hors de cet historique. Les exemples incluent des messages automatiques et la confirmation d’une expédition ou de la disponibilité au retrait en ajoute un. Le SAV reste manuel. Aucun e-mail ne part et rien ne persiste après rechargement.

Lancer `node test-contact.cjs` après génération.

## Tableau de bord

Ouvrir `dashboard-v1-standalone.html` ou choisir Accueil. Les chiffres portent sur toute la simulation. Les encaissements incluent la livraison et les commandes annulées payées en attente de remboursement. Les remboursements enregistrés sont déduits. La valeur du stock reprend les exemplaires disponibles à leur prix catalogue, sans compter les packs une deuxième fois.

Les raccourcis « À traiter » ouvrent les filtres des commandes. Une demande SAV avec remboursement prévu peut figurer dans les deux filtres. Les cinq commandes les plus récentes ouvrent directement leur fiche.

Lancer `node test-dashboard.cjs` après génération.

## Paramètres

Ouvrir `settings-v1-standalone.html` ou choisir la roue dentée de l’administration. Chaque rubrique conserve son brouillon pendant la navigation. Enregistrer applique la rubrique dans l’onglet et Annuler restaure sa dernière version enregistrée.

Les adresses alimentent les documents et les étiquettes. Les ventes manuelles utilisent les tarifs, le poids des emballages, les moyens de paiement actifs, les remises et le délai des virements. Les nouvelles ventes conservent leurs coordonnées de facturation, taux et frais. Les réservations existantes conservent leur échéance. La maquette admin ne simule pas de nouvelle transaction en ligne. Les fichiers autonomes clients restent indépendants.

Les paramètres de messagerie alimentent les aperçus. SMTP, les comptes et les droits sont simulés. Aucun envoi, contrôle d’accès réel ou stockage durable. Utiliser exclusivement des données fictives. Les réglages sont réinitialisés au rechargement.

Lancer `node test-settings.cjs` après génération.
