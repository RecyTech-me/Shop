# Audit UI et parcours · RecyTech Shop V2

20 décembre 2026 · Boutique et administration · Branche v2

**Décision de livraison** — Front utilisable pour valider les parcours sur données fictives. Publication bloquée tant que la boutique et l’administration ne partagent pas un état serveur fiable. Aujourd’hui, une commande peut apparaître comme payée à l’écran sans qu’un encaissement existe. Une actualisation perd son suivi.

## Deuxième passe de validation

- Le menu principal ne contient plus de rubrique E-mails. Dans un dossier, « Prévenir le client » propose le message adapté au retrait, à l’expédition ou à la fin du traitement. Le changement de statut seul ne déclenche aucun envoi. « Messages » regroupe la rédaction libre, les pièces jointes, les tentatives, les échecs et le renvoi avec confirmation. Les modèles restent modifiables dans Paramètres → Messagerie.
- Le dossier affiche chaque colis, son transporteur, son suivi et son étiquette numérotée. Les doublons de suivi sont refusés. Les colis calculés peuvent être complétés par des colis supplémentaires sans changer le montant facturé. Le message d’expédition reprend les suivis renseignés.
- Une galerie avec miniatures et navigation au clavier présente le pack et ses composants. Les photos secondaires des autres modèles dépendent des ressources disponibles. La boutique locale et l’admin ne partagent pas encore les photos ajoutées.
- Le passage de commande et la récupération du suivi affichent un état d’attente et proposent une nouvelle tentative hors connexion. Les tests de coupure s’appuient sur le statut réseau du navigateur. Il faudra traiter les réponses réelles du serveur, notamment les délais et les requêtes acceptées sans réponse.
- Un lien invalide ou expiré ouvre la demande de renouvellement. La simulation remplace le lien d’une commande connue en mémoire. En production, le lien devra être communiqué uniquement à l’adresse vérifiée du destinataire.
- Dans Paramètres → Équipe et accès, un membre peut être suspendu ou réactivé sans perdre ses droits. Le propriétaire est protégé dans l’interface. Les droits restent simulés et n’autorisent aucune exposition de cet environnement.
- Firefox 162 en mode sans interface, aux largeurs 390 et 1 440 px, a affiché le catalogue, la galerie du pack, la fenêtre de rédaction et la page des accès sans débordement horizontal de page. Les images réseau étaient désactivées pour ce contrôle.

## Méthode

Comparaison du cadrage V2, des décisions de design, des maquettes et des vues du shop existant (catalogue, fiche, panier, checkout, confirmation, pied de page, contenus, commandes, ventes, produits, catégories, promotions, statistiques, comptes et paramètres). Inspection des interactions dans les sources, puis exécution de parcours Chromium et de tests de régression sur le front assemblé. La comparaison concerne les fonctions visibles et les parcours métier. Elle ne certifie ni les données historiques ni les services de production.

## Boutique

| Zone et friction | Réponse intégrée | Critère restant |
|---|---|---|
| Pages isolées et navigation imprévisible | Un point d’entrée catalogue, logo vers la boutique, historique, retour à la carte, titre de page et état introuvable. Les scénarios de test ne sont plus dans le parcours public. | Rétablir les URL historiques et les redirections sans perdre les liens des anciens e-mails. |
| Recherche et prix | Recherche sans accents, filtre actif, erreur pour les bornes inversées, réinitialisation. Le modèle à 50 et 65 CHF reste trouvable à partir de 60 CHF avec la bonne option. | Tester le chargement lent, l’échec réseau et un catalogue beaucoup plus grand avec l’API. |
| Choix du matériel | Carte entière cliquable, pack intégré au premier rang, liens vers les composants, zoom clavier et photo locale de secours. Les options restent rattachées au modèle. | Relier les galeries, l’ordre des photos et les mises en avant à la publication admin. |
| Panier perdu au rechargement | Restauration des références, configurations, quantités, option câble, retrait et code. Recalcul au lieu de conserver un total figé. Le supplément vidéo de 5 CHF ne double pas pour deux écrans sur une ligne. | Revalider côté serveur les configurations, prix, stocks partagés avec les packs et promos à la confirmation. |
| Frais difficiles à anticiper | Livraison dès le panier, calcul par colis, information secondaire et retrait sans lieu imposé. | Valider poids et formats admissibles. Les valeurs d’essai sont 1 kg d’emballage par colis, plafond 30 kg et câble 150 g. Tarif de 12 CHF jusqu’à 10 kg inclus puis 21 CHF par colis. |
| Commande incomplète | Téléphone, note client, adresse de facturation distincte, relecture et retour depuis les conditions. Cumul du code et de la réduction du moyen de paiement. | Prévoir erreurs de validation serveur au champ concerné, soumission en cours, réponse tardive et prévention des doublons. |
| Accès à une commande | Recherche par référence et e-mail dans la page courante, lien récent, modification avant préparation, confirmation d’annulation, reprise de paiement sur la même commande et demande de garantie ou de retour. | Envoyer un lien sécurisé, gérer expiration, renvoi, réouverture sur un autre appareil et affichage des vrais événements. Les coordonnées ne sont pas mises dans le panier sauvegardé. |
| Liens de pied de page | Conditions, confidentialité, retours et garanties accessibles depuis la boutique. | Faire valider les textes repris du site existant, les coordonnées, les délais et les liens associatifs avant publication. |

## Administration

| Zone | Couverture actuelle | À compléter |
|---|---|---|
| Accueil et statistiques | Navigation unifiée, filtres de période et paiement, encaissements, remboursements, produits, export CSV sans e-mail. | Réconcilier les montants avec les transactions réelles et tester les changements de jour en Suisse. |
| Commandes et SAV | Liste, recherche, détail, paiement, préparation, retrait, suivi, note client, mémo privé, enregistrement d’un remboursement externe. | Synchroniser les suivis par colis et les événements du transporteur. Historiser les actions côté serveur. |
| Vente manuelle | Parcours commun mobile et bureau, téléphone, mémo, remise en CHF contrôlée, récapitulatif et facture. | Recalculer le montant définitif et réserver les exemplaires dans la même opération serveur. |
| Produits et stock | Un modèle avec options, brouillons, photos réordonnables, description courte, mise en avant, notes internes, catégories supplémentaires, recherche, lots, identification, mouvements et export. | Synchroniser la disponibilité avec la boutique, gérer le conflit de réservation et protéger les exemplaires liés aux anciennes commandes. |
| Promotions | Portée par produits inclus ou exclus et cumul des réductions de paiement. | Valider concurrence, plafonds, arrondis et éligibilité des lots sur les vrais prix. |
| Documents et e-mails | Facture, bon, étiquette, modèles et pièces jointes accessibles depuis les dossiers. Vérification de l’absence du mémo privé sur la facture. | Archivage des versions, envoi réel, statut de remise, file de tentatives persistante et test de configuration. |
| Comptes et réglages | Écrans de connexion et de compte, saisie sensible désactivée, paramètres sur exemples. | Authentification par mot de passe, sessions, droits par action, gestion des accès, récupération de compte et journal d’audit. L’accès direct à l’admin locale est ouvert. |

Les avis publics, l’inventaire physique, le comparateur et une gestion commerciale élargie restent hors périmètre. Aucun effacement de données historiques n’est nécessaire.

## Vérifications exécutées

- Reconstruction sans les maquettes, ressources locales incluses. Chromium aux largeurs 320, 390, 768, 1 024 et 1 440 px, en fichier local, version autonome ou HTTP selon la largeur. Vérification des débordements, des noms accessibles des contrôles, du retour navigateur et des parcours critiques avec réduction des animations.
- Premier Tab vers « Aller au contenu », ouverture et fermeture du zoom, recherche, prix, pack, panier rechargé, code et espèces, facturation, suivi, modification et annulation. Cas chiffrés vérifiés avec 50 CHF ramenés à 45 puis 40.50 CHF et deux écrans avec un câble à 95 CHF avant frais.
- Échec de paiement et livraison injectés dans le test pour vérifier la reprise par virement et la garantie. Vente manuelle de 50 CHF avec remise de 10 CHF puis réduction espèces donnant 36 CHF sur la facture.
- Treize suites admin sur l’assemblage final couvrent documents, commandes, inventaire des exemplaires, produits, contact, e-mails, photos, stock, SAV, promotions, tableau de bord, réglages et ventes.
- Restent à tester sur appareils réels Safari iOS, lecteur d’écran, zoom à 200 %, clavier mobile, impression et scan. Les essais Chromium ne constituent pas une certification d’accessibilité. Aucun test de débit réel, de délivrabilité ou de migration.

## Ordre de mise en service recommandé

1. **Bloquant** — Brancher une source commune en lecture sur un environnement de test et contrôler la correspondance des anciens identifiants, slugs, commandes et médias. Maintenir GET /api/products et /wp-json/wc/v3/products pour la landing. Protéger les routes admin avant toute exposition.
2. **Bloquant** — Persister une commande de bout en bout, attribuer chaque appareil une seule fois et permettre sa réouverture par lien sécurisé. Vérifier deux acheteurs simultanés sur le dernier exemplaire. Réserver une heure en ligne et sept jours par virement. Définir la durée pour le retrait en espèces.
3. **Bloquant** — Connecter les confirmations de Stripe et Swiss Bitcoin Pay, les virements, les expirations et les notifications. Un échec suivi d’une reprise doit conserver une seule commande et un seul encaissement. Distinguer annulation et remboursement enregistré.
4. **Avant ouverture** — Raccorder les états d’attente, d’erreur, de suivi multicolis, d’accès et de renvoi aux réponses serveur. Vérifier les documents, les textes publics et le parcours sur mobile réel. Répéter la migration et le retour arrière sur copie avant toute bascule.
