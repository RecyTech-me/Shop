const accountLink = makeText('a', 'Mon compte', 'pref-link')
accountLink.href = '#compte'
$('settingsTitle').parentElement.append(accountLink)
$('accountForm').onsubmit = (e) => e.preventDefault()
function openAccount(login) {
  $('accessTitle').textContent = login ? 'Connexion' : 'Mon compte'
  $('passwordTitle').textContent = login ? 'Mot de passe' : 'Mot de passe actuel'
  $('accessSubmit').textContent = login ? 'Se connecter' : 'Enregistrer'
  $('newPassword').hidden = $('repeatPassword').hidden = login
  $('loginName').value = login ? '' : 'admin@example.org'
  $('accessBack').hidden = login
  $('accessNext').href = login ? '#accueil' : '#connexion'
  $('accessNext').textContent = login ? 'Retour au tableau de bord local' : 'Voir l’écran de connexion'
  transitionTo($('access'))
  $('accessTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
