# Commande sans compte

Ouvrir checkout-v1-standalone.html sans fragment pour démarrer avec deux articles. Le lien de retour permet de modifier le panier et de choisir le retrait sur rendez-vous. Utiliser des coordonnées fictives.

La maquette reprend le catalogue et le panier autonomes. Les montants et poids sont illustratifs. La remise de 10 % pour les espèces au retrait et le bitcoin porte sur les articles, hors port. Les délais de réservation prévus restent de 1 heure en ligne et de 7 jours par virement. La simulation vide le panier en mémoire sans transmettre les coordonnées, créer de commande, réserver de stock ou encaisser de paiement.

Après une modification du panier, reconstruire d’abord son fichier autonome. Dans ce dossier, exécuter `node build.cjs` puis `node test-checkout.cjs`. Les tests simulent le DOM et les événements. Ils ne vérifient ni le rendu ni la validation native du navigateur.

Pour tester tout le parcours sans panier prérempli, ouvrir le fichier avec le fragment `#catalogue`. Avec jsdom 31.0.1 disponible dans le chemin des modules Node, exécuter `node test-journey.cjs` puis `node test-journey.cjs --http`. Ces tests parcourent le HTML assemblé en simulant les deux contextes d’ouverture, local et HTTPS. Ils vérifient aussi la validation des champs dans jsdom.
