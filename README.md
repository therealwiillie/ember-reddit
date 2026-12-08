# Ember

A personal Reddit client for Android, built for one person's own use. It is not on the Play Store.

Ember is a small Kotlin app that shows `old.reddit.com` in WebViews and restyles it with its own CSS and JavaScript: black background, full-width cards, big vote and comment buttons, and a bottom bar whose tabs stay loaded so switching is instant. You log in on Reddit's own login page inside the app. There is no Reddit API key and no server, and the app never sees or stores your password. Only the WebView's own cookies keep you logged in.

The design is original. No code or assets come from any other Reddit app.

## How updates work

Every change pushed to the `main` branch is built by GitHub Actions and published as a release. The app checks for a newer release when you open it.

- If only the look changed (`ember.css`, `ember.js`), the app downloads the new files and uses them straight away. Nothing to install.
- If the app's own code changed, the app shows **Update available**. Tap **Update** and confirm Android's question.

To check by hand: press and hold the **Profile** tab, tap **Updates**, then **Check now**. The same screen shows which version you are on.

The version number (such as 1.6) lives in `version.txt` and is raised with every update.

## First install

1. On your phone, open `https://github.com/therealwiillie/ember-reddit/releases/latest`.
2. Under **Assets**, tap **Ember.apk**, then open the downloaded file and tap **Install**.
3. The first time, Android asks you to allow your browser to install apps. Tap **Settings**, switch on **Allow from this source**, then go back.

## Where things are

| File | What it does |
| --- | --- |
| `app/src/main/java/app/ember/reader/MainActivity.kt` | The app: tabs, login cookies, back button, pull-to-refresh, which links open in the browser |
| `app/src/main/java/app/ember/reader/Updater.kt` | The in-app updater |
| `app/src/main/assets/ember.css` | The look: colours, cards, text sizes, button sizes. Colours are at the top. |
| `app/src/main/assets/ember.js` | Rearranges each post and comment so the buttons sit in one row, adds full-width image previews |
| `app/src/main/res/menu/bottom_nav.xml` | The five bottom-bar tabs |
| `.github/workflows/build.yml` | The cloud build that produces and publishes `Ember.apk` |

The signing key is not in this repository. The cloud build reads it from the `SIGNING_KEY_BASE64` repository secret.
