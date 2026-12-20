# Déploiement de la boutique V2

Le serveur vérifie la branche publique main toutes les 90 secondes. Le service shop-v2-update ne publie que le commit de tête après le succès du workflow CI déclenché par un push et de son job verify. Une PR, une autre branche, un test échoué ou une réponse GitHub indisponible ne déclenchent aucune bascule. Le serveur lit GitHub sans clé privée. La clé du catalogue historique reste limitée à son ancienne tâche.

Le programme installé dans /usr/local/lib/recytech-v2 appartient à root. Il s’exécute sous le compte recytech. Il construit le frontend et installe les dépendances backend verrouillées sans scripts npm. Il conserve le chemin de la base existante et les réglages de paiement. Il ne lance jamais la migration initiale. Les évolutions du schéma doivent rester compatibles avec la version précédente pour permettre un retour du code.

Après le redémarrage, vérifier le champ release de /healthz, la page d’accueil, la liste des produits et l’administration. Une erreur de contrôle entraîne une tentative de restauration du lanceur précédent. Un commit marqué FAILED reste bloqué jusqu’à une nouvelle révision. Les quatre dernières versions sont conservées. Pour corriger une régression applicative après ouverture, pousser un correctif ou un revert sur main. Ne pas restaurer une ancienne base par-dessus les ventes.

Les journaux sont disponibles avec `journalctl -u shop-v2-update.service`. Le minuteur peut être suspendu avec `systemctl disable --now shop-v2-update.timer`. La modification du minuteur ou du programme de publication lui-même nécessite une réinstallation par un administrateur du serveur. Les mises à jour de la boutique n’en ont pas besoin.
