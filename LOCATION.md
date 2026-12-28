# Module de location

Lancer le shop avec les instructions du README. Le serveur ouvre la boutique sur `http://127.0.0.1:4174` (bouton **Louer du matériel** dès qu’au moins un modèle est ouvert à la location dans le parc) et l’administration sur `http://127.0.0.1:4174/admin#locations`. Les réglages globaux (délais, services, logiciels, listes de contrôle) se trouvent dans **Paramètres → Locations**. Pour désactiver le module, définir `DISABLE_RENTALS=1`.

## Préparer le parc

1. Dans **Locations → Parc**, choisir un produit publié et renseigner les montants en CHF pour 1, 7 et 30 jours et la caution. Cocher la configuration logicielle pour les ordinateurs.
2. Choisir les exemplaires ouverts à la location. Le mode « Vente et location » permet la vente jusqu’à l’émission d’un devis. La disponibilité à la vente revient après la levée de tous les engagements sur l’exemplaire.
3. Dans **Paramètres → Locations**, configurer les réglages, les systèmes/logiciels et les listes de contrôle par catégorie. Les frais de retard sont nuls par défaut.
4. Retourner à la boutique. Le bouton **Louer du matériel** apparaît dès qu’un modèle publié et disponible dans le parc y est autorisé.

## Parcours client et devis

Le panier locatif utilise des dates communes, jour de retour compris. Le total affiché est une estimation recalculée côté serveur et confirmée sur devis. Les choix sont conservés dans l’onglet. Envoyer une demande (avec téléphone facultatif et acceptation des conditions) génère un e-mail de confirmation client, une alerte équipe (si configurée) et un lien privé de suivi (`/#devis/<token>`). Le client peut annuler sa demande tant qu’aucun devis n’a été émis.

Dans **Locations → Dossiers**, filtrer par statut, créer un dossier manuellement (**+ Nouvelle location**), ajuster ou réviser le devis et ses conditions (avec attribution optionnelle par configuration matérielle). Le shop vérifie à nouveau toutes les lignes et bloque le lot à l’envoi. La validité est de 72 h par défaut, au plus tard jusqu’à la fin du premier jour réservé, en heure suisse. Le PDF disponible côté client et administration reprend la dernière étape atteinte (demande, devis ou contrat), même après annulation. Si le client a réservé une configuration matérielle précise, le remplacement doit respecter cette configuration.

Dans **Statistiques → Locations**, les encaissements nets et les retenues suivent la date de chaque opération en heure suisse. Une restitution de paiement diminue les encaissements du jour du remboursement. Les cautions détenues correspondent au solde à la fin de la période. Le CSV reprend ces mêmes montants.

En mode production, les paiements anticipés en ligne acceptent le virement bancaire (coordonnées IBAN affichées sur le suivi client), la carte via Stripe Checkout (webhook idempotent) et le Bitcoin via sattle.me (polling automatique) selon les prestataires configurés. Les e-mails de location passent par la file SMTP du shop (`rental_mail_delivery`) et restent consultables dans **Locations → Actions → Messages**.

Chaque lot se traite par étape (la remise est possible dès la veille du début de location). Les appareils dont un contrôle obligatoire manque restent à cette étape. La réception du matériel et sa remise en stock sont distinctes, les photos d’état WebP sont stockées sur disque dans `rental-photos/` (avec suppression propre), et toute caution non restituée sur un dossier terminé remonte en alerte. Un paiement encaissé peut être remboursé (`Remboursement du paiement`) avant annulation.

Si un paiement arrive après annulation, une alerte signale la somme à rembourser. Effectuer le remboursement chez le prestataire puis enregistrer le justificatif dans le dossier. Cette saisie ne déclenche aucun virement.

Une facture Bitcoin encore en attente à l’échéance conserve la réservation jusqu’au résultat du prestataire. En cas de versement partiel à l’expiration de la facture, vérifier la référence dans Sattle.me et saisir manuellement la contre-valeur en CHF avant de demander le solde.

## Vérification

Depuis la racine, lancer `npm test`. La suite `backend/test/rentals.test.cjs` utilise une base en mémoire et ajoute temporairement un huitième portable aux données de démonstration. La suite couvre aussi la concurrence des réservations, le retour partiel, les montants et le parcours mobile.

Les bases SQLite, les photos privées et les identifiants locaux sont exclus du dépôt. Les tarifs et l’activation des exemplaires résident dans la base de travail.
