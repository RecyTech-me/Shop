# Pilote local de location

Lancer le shop avec les instructions du README. Le serveur local ouvre la boutique sur http://127.0.0.1:4174 et l’administration sur http://127.0.0.1:4174/admin#locations. Le module reste désactivé sur le serveur de production.

## Préparer le parc

1. Dans **Locations → Parc**, choisir un produit publié et renseigner les montants en CHF pour 1, 7 et 30 jours et la caution. Cocher la configuration logicielle pour les ordinateurs.
2. Choisir les exemplaires ouverts à la location. Le mode « Vente et location » permet la vente jusqu’à l’émission d’un devis. La disponibilité à la vente revient après la levée de tous les engagements sur l’exemplaire.
3. Dans **Plus**, configurer les logiciels par système, les contrôles par catégorie et les tarifs de service. Les frais de retard sont nuls par défaut.
4. Retourner à la boutique. Le bouton Location apparaît dès qu’un modèle publié et disponible dans le parc y est autorisé.

## Tester une demande

Le panier locatif utilise des dates communes, jour de retour compris. Le total est recalculé côté serveur. Les choix sont conservés dans l’onglet. Envoyer une demande puis conserver le lien privé de suivi. Toute personne disposant de ce lien peut accepter le devis.

Dans **Dossiers**, ajuster le devis et ses conditions. Le shop vérifie à nouveau toutes les lignes et bloque le lot à l’envoi. La validité est de 72 h par défaut, au plus tard jusqu’à la fin du premier jour réservé, en heure suisse. Le délai de paiement anticipé commence à l’acceptation.

Les messages et les alertes de retour en stock restent dans **Plus → Messages**. Le serveur vérifie les échéances toutes les 30 secondes. Pour simuler un règlement anticipé, utiliser le suivi client puis enregistrer le paiement dans le dossier. Une déclaration du client suspend l’expiration pendant la vérification. La caution est comptabilisée séparément. Aucun virement, débit, remboursement ou envoi SMTP réel n’est déclenché.

Chaque lot se traite par étape. Les appareils dont un contrôle obligatoire manque restent à cette étape. Pour tester la remise, choisir une période incluant aujourd’hui et enregistrer les montants nécessaires. La réception du matériel et sa remise en stock sont distinctes.

## Vérification

Depuis la racine, lancer `npm test`. La suite `backend/test/rentals.test.cjs` utilise une base en mémoire et ajoute temporairement un huitième portable aux données de démonstration. La suite couvre aussi la concurrence des réservations, le retour partiel, les montants et le parcours mobile.

Les bases SQLite, les photos privées et les identifiants locaux sont exclus du dépôt. Les tarifs et l’activation des exemplaires résident dans la base de travail.
