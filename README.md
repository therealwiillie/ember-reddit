# Ember

A personal Reddit client for Android. Private, for one person's own use, not for the Play Store.

Ember is a small Kotlin app with a single WebView that shows `old.reddit.com` and restyles it with its own CSS and JavaScript: black background, full-width cards, big vote and comment buttons, and a bottom bar. You log in on Reddit's own login page inside the app. There is no Reddit API key, no server, and the app never sees or stores your password. Only the WebView's own cookies keep you logged in.

The design is original. No code or assets come from any other Reddit app.

## Install or update on your phone

1. On your phone, open this page in Chrome while signed in to GitHub:
   `https://github.com/therealwiillie/ember-reddit/releases/latest`
2. Under **Assets**, tap **Ember.apk**.
3. Open the downloaded file and tap **Install** (or **Update**). The first time, Android asks you to allow Chrome to install apps. Tap **Settings**, switch on **Allow from this source**, then go back.

Every change pushed to the `main` branch is built automatically by GitHub Actions and published as a new release, so updating is always those same three steps.

## Where things are

| File | What it does |
| --- | --- |
| `app/src/main/java/app/ember/reader/MainActivity.kt` | The app: WebView, login cookies, back button, pull-to-refresh, bottom bar, which links open in the browser |
| `app/src/main/assets/ember.css` | The look: colours, cards, text sizes, button sizes. Colours are at the top. |
| `app/src/main/assets/ember.js` | Rearranges each post and comment so the buttons sit in one row, adds full-width image previews |
| `app/src/main/res/menu/bottom_nav.xml` | The five bottom-bar tabs |
| `.github/workflows/build.yml` | The cloud build that produces `Ember.apk` |
| `app/ember-debug.keystore` | A fixed signing key so each new build installs over the previous one. It is not a secret worth protecting, but it is the reason this repository should stay private. |
