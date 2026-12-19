# Suivi de commande

Ouvrir tracking-v1-standalone.html pour consulter une commande fictive. Le sélecteur au bas de la page remplace cet exemple par un scénario indépendant et réinitialise les modifications de démonstration. Choisir « Paiement échoué » pour réessayer ou changer de moyen de paiement. Le scénario « Livraison effectuée » permet de tester les retours et la garantie.

Le lien de retour à la boutique donne accès au parcours complet. Après une simulation, la confirmation et le pied de page ouvrent la dernière commande de cet onglet. Ses articles, frais, coordonnées et options proviennent du panier et du formulaire. Les paiements en ligne sont simulés comme réussis, les virements et les espèces restent à régler. Seules des données fictives doivent être utilisées.

La maquette conserve une seule commande en mémoire. Recharger le fichier rétablit l’exemple. Aucun compte, lien sécurisé par e-mail, accès à des commandes réelles, envoi de demande, paiement, mouvement de stock ou remboursement. La période de retour et la garantie ne sont pas calculées dans les scénarios. Les changements de mode de livraison nécessitant un ajustement du total sont hors périmètre.

Pour reconstruire après la maquette de commande, exécuter `node build.cjs`. Pour le test DOM, rendre jsdom 31.0.1 disponible dans le chemin des modules Node puis exécuter `node test-tracking.cjs`.
