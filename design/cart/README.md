# RecyTech Shop V2 — Panier

Ouvrir cart-v1-standalone.html sans fragment pour afficher un panier de démonstration avec un OptiPlex 7060 de 16 Go et un écran P2417H accompagné d’un câble vidéo. Ouvrir avec #catalogue pour démarrer avec un panier vide.

Le catalogue, les fiches et le panier sont intégrés dans ce fichier. Les maquettes précédentes restent disponibles séparément. Les modifications du panier sont temporaires et disparaissent au rechargement. Les prix et stocks sont fictifs. Les photos intégrées peuvent être remplacées par les originaux publics de shop.recytech.me si le navigateur y a accès.

Le bouton de commande signale la limite de la maquette. Aucun paiement ni envoi de commande. Les tests avec DOM simulé se lancent avec node test-cart.cjs. Le rendu en navigateur reste à vérifier.

Pour reconstruire le fichier depuis ce dossier, utiliser node build.cjs avec le catalogue autonome dans ../catalogue.

Le panier propose le retrait gratuit sur rendez-vous ou une estimation par colis de 12 CHF jusqu’à 10 kg inclus et 21 CHF au-delà. Les poids de démonstration dans shipping.js alimentent les caractéristiques et le panier. Les câbles optionnels ajoutent 150 g chacun. La marge de 1 kg par colis et la limite de 30 kg sont des hypothèses à valider. Le regroupement par poids décroissant ne tient pas compte des dimensions ni de la fragilité. Un poids manquant ou hors limite bloque la livraison. Le retrait reste possible.

La deuxième image du 7060 est prioritaire, puis la première, puis la miniature intégrée qui est déjà tronquée. Le rendu distant est à vérifier.

Le câble vidéo est réservé aux écrans et vidéoprojecteurs. Un câble par ligne équipée ajoute 5 CHF et 150 g indépendamment de la quantité. Le tarif est visible en édition et sur la fiche avant ajout. Les tarifs de livraison sont accessibles via le bouton d’information.
