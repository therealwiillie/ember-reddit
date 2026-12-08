# Ember

A personal Reddit client for Android, built for one person's own use. It is not on the Play Store.

Ember is a small Kotlin app that shows `old.reddit.com` in WebViews and restyles it with its own CSS and JavaScript: a true-black background, every post drawn as the same small card, and a slide-out menu on the left as the only navigation. r/all and Home stay loaded in the background so switching between them is instant. You log in on Reddit's own login page inside the app. There is no Reddit API key and no server, and the app never sees or stores your password. Only the WebView's own cookies keep you logged in.

## Getting around

- Open the menu with the button at the top left, or swipe in from the middle of the left edge.
- The top of the menu has Inbox, Profile, Search, Submit and Settings, then a box that filters your subreddits and jumps to any subreddit by name.
- Tap a hollow star to make a subreddit a favourite; tap a filled star to undo it. Pull down inside the menu to reload your subscriptions (otherwise they are refreshed at most once a day).
- In a feed, tap a picture's thumbnail to grow it inside its card and tap the picture to shrink it. Reddit videos play in place. YouTube and other links open in their own app or the browser. Tap anywhere else on a card for the comments.

The design is original. No code or assets come from any other Reddit app.

## How updates work

Every change pushed to the `main` branch is built by GitHub Actions and published as a release. The app checks for a newer release when you open it.

- If only the look changed (`ember.css`, `ember.js`), the app downloads the new files and uses them straight away. Nothing to install.
- If the app's own code changed, the app shows **Update available**. Tap **Update** and confirm Android's question.

To check by hand: open the menu, tap **Settings**, then **Check for updates**, then **Check now**. The same screen shows which version you are on.

The version number (such as 1.6) lives in `version.txt` and is raised with every update.

## First install

1. On your phone, open `https://github.com/therealwiillie/ember-reddit/releases/latest`.
2. Under **Assets**, tap **Ember.apk**, then open the downloaded file and tap **Install**.
3. The first time, Android asks you to allow your browser to install apps. Tap **Settings**, switch on **Allow from this source**, then go back.

## Where things are

| File | What it does |
| --- | --- |
| `app/src/main/java/app/ember/reader/MainActivity.kt` | The app: the pages, login cookies, back button, pull-to-refresh, settings, which links open in other apps |
| `app/src/main/java/app/ember/reader/SideMenu.kt` | The slide-out menu: favourites, subscriptions, the subreddit search box |
| `app/src/main/java/app/ember/reader/Updater.kt` | The in-app updater |
| `app/src/main/assets/ember.css` | The look: colours, cards, text sizes, button sizes. Colours are at the top. |
| `app/src/main/assets/ember.js` | Draws every post as the same card, and decides what a tap does (comments, grow a picture, play a video, open a link) |
| `app/src/main/res/layout/activity_main.xml` | The screen layout: title bar, page area and the menu panel |
| `.github/workflows/build.yml` | The cloud build that produces and publishes `Ember.apk` |

The signing key is not in this repository. The cloud build reads it from the `SIGNING_KEY_BASE64` repository secret.
