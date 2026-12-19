# Administration des commandes

Ouvrir orders-v1-standalone.html pour explorer neuf commandes fictives. La recherche accepte les noms, les numéros et les adresses e-mail. Les compteurs des filtres suivent la recherche.

Une fiche permet de confirmer chaque étape, de constater un virement ou un encaissement en espèces et d’enregistrer un remboursement intégral déjà effectué en dehors du shop. La vue client partage l’état de la fiche et permet de tester les actions du client, y compris le paiement après un échec. Les demandes de SAV sont en lecture seule côté administration.

Maquette locale sans authentification, base de données, envoi de mail, paiement, remboursement réel ou modification de stock. Les données sont réinitialisées au rechargement. Ne saisir que des informations fictives.

Après avoir reconstruit la maquette de suivi, exécuter `node build.cjs` dans ce dossier puis `node test-orders.cjs` avec jsdom 31.0.1 dans le chemin des modules Node.

Le tableau affiche 20 commandes par page. Les boutons Date et Montant inversent le tri. La recherche et les filtres repartent de la première page. En revenant d’une fiche, la liste conserve sa position et le tri choisi. Le filtre Annulées inclut les remboursements à traiter. Une commande peut donc figurer dans les deux compteurs. Les heures sont fictives. Le test de pagination utilise 41 commandes en mémoire.
