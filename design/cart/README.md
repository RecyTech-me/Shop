# RecyTech Shop V2 — Panier

Ouvrir cart-v1-standalone.html sans fragment pour afficher un panier de démonstration avec un OptiPlex 7060 de 16 Go et un écran P2417H accompagné d’un câble vidéo. Ouvrir avec #catalogue pour démarrer avec un panier vide.

Le catalogue, les fiches et le panier sont intégrés dans ce fichier. Les maquettes précédentes restent disponibles séparément. Les modifications du panier sont temporaires et disparaissent au rechargement. Les prix et stocks sont fictifs. Les photos intégrées peuvent être remplacées par les originaux publics de shop.recytech.me si le navigateur y a accès.

Le bouton de commande signale la limite de la maquette. Aucun calcul de port, paiement, envoi de commande ou accès aux données de production. Les tests avec DOM simulé se lancent avec node test-cart.cjs. Le rendu en navigateur reste à vérifier.

Pour reconstruire le fichier depuis ce dossier, utiliser node build.cjs avec le catalogue autonome dans ../catalogue.
