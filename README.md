# Ember

A personal Reddit client for Android, built for one person's own use. It is not on the Play Store.

Ember is a small Kotlin app that shows `old.reddit.com` in WebViews and restyles it with its own CSS and JavaScript: a true-black background, every post drawn as the same small card, and a slide-out menu on the left as the only navigation. r/all and Home stay loaded in the background so switching between them is instant. You log in on Reddit's own login page inside the app. There is no Reddit API key and no server, and the app never sees or stores your password. Only the WebView's own cookies keep you logged in.

## Getting around

- Open the menu with the button at the top left, or swipe right starting anywhere on the left half of the screen.
- The top of the menu has Inbox, Profile and Settings, then a box that filters your subreddits and jumps to any subreddit by name. The list below it runs Defaults, Multireddits (when you have some), Favourites, Subscriptions. Favourites and subscriptions show each subreddit's icon (a coloured letter where it has none); the icons arrive with the subscription list and are kept on the phone.
- Press and hold a star to make a subreddit a favourite, or to undo it. A quick tap on a star does nothing. Pull down inside the menu to reload your subscriptions and multireddits (otherwise they are refreshed at most once a day).
- Search and Submit are at the top right. Inside a subreddit, Search looks in that subreddit unless you switch on "Search all of Reddit", and Submit starts a post there. Submit is hidden on All, Home, Popular and multireddits.
- Inside a subreddit, or on any post, swipe in from the middle of the right edge for the subreddit's description, member numbers and a Subscribe or Unsubscribe button. It closes with a clear sideways swipe, a tap outside it, or Back; scrolling up and down inside it never closes it.
- Feeds load the next page by themselves as you get near the end, one page at a time. If Reddit refuses, loading stops and a "Try again" button appears.
- Tap a thumbnail to open the picture, gallery or Reddit video full screen. Pinch or double-tap to zoom, drag to move around, swipe sideways through a gallery (the counter shows "2 / 5"). Tap the picture or video once, swipe up or down, press Back or tap the cross to close; you return to exactly where you were. Videos play with sound, with play/pause, a seek bar and a mute button; the mute choice is remembered. The download button saves the picture, GIF or video (with its sound) to the phone's gallery, in Pictures/Ember or Movies/Ember. YouTube and other links open in their own app or the browser.
- Tap anywhere else on a card to open the post. The card appears at once and the comments fill in underneath; the feed stays loaded below, so Back is instant and returns to the same place. AutoModerator's comments start folded; tap the top line of any comment to fold or unfold it. "Add a comment" and Reply open a text box with a Post button.
- Feeds and posts you opened recently are kept on the phone, so they show at once and are then brought up to date quietly. Settings has **Clear cache**, and **Fast loading** to switch this way of loading off. Settings > Diagnostics shows how long recent pages took.
- The up arrow turns orange and the down arrow blue only once Reddit has accepted the vote. Tap the same arrow again to take the vote back.
- Comments always open in **Top** order, whatever the subreddit or your Reddit account prefers. The button above the comments shows the order in use and offers Best, New, Controversial, Old and Q&A for that post only.
- A post that links outside Reddit shows the site's name (for example `youtube.com`) beside its type label.
- A person's profile is drawn by Ember: their posts as the usual cards, their comments in the same style as comments on a post, each under a line naming the subreddit and post. Tap a comment to open that post at that comment; **Context** shows it with the comments it answered. Swipe in from the right edge of a profile for their karma and account age, with Send a message, Follow and Block. Your own profile has Saved, Upvoted, Downvoted and Hidden tabs.
- Search has a Sort button (Relevance, Top, New, Comments), a time button, switches for "Only in r/…" and "Include NSFW", folded "Search tips", and matching subreddits and people above the posts. More results load as you scroll.
- The inbox is drawn by Ember too: replies and mentions as comments under the post they are on, private messages in the same frame, each with a Reply button. Opening it marks your messages as read, as Reddit's own inbox does.
- Your own profile's panel has **Blocked users**, which opens Reddit's list of the people you have blocked.
- Pages do not zoom with a pinch or a double tap. Zoom is in the full-screen picture viewer only.
- Settings has sixteen colour themes.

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
| `app/src/main/java/app/ember/reader/SideMenu.kt` | The slide-out menu: multireddits, favourites, subscriptions, the subreddit search box |
| `app/src/main/java/app/ember/reader/InfoPanel.kt` | The panel on the right with the current subreddit's description and Subscribe button |
| `app/src/main/java/app/ember/reader/UserPanel.kt` | The panel on the right of a person's profile: karma, account age, message, follow, block |
| `app/src/main/java/app/ember/reader/Themes.kt` | Every theme's colours. `tools/check_themes.py` checks their contrast and writes `res/values/theme_styles.xml` from them |
| `tools/icon/` | The app icon's drawing and the script that makes every size of it |
| `app/src/main/java/app/ember/reader/MediaViewer.kt` | The full-screen viewer: pictures, galleries and the video player (Media3 ExoPlayer) |
| `app/src/main/java/app/ember/reader/ZoomImageView.kt`, `ViewerDragLayout.kt` | Pinch, double-tap and drag for a picture; swipe down to close |
| `app/src/main/java/app/ember/reader/MediaSaver.kt` | Downloads to the gallery, joining a Reddit video's picture and sound into one file |
| `app/src/main/java/app/ember/reader/IconStore.kt` | Subreddit icons for the menu, downloaded once and kept on the phone |
| `app/src/main/java/app/ember/reader/EmberDrawerLayout.kt` | Keeps the right panel open unless a swipe is clearly sideways |
| `app/src/main/java/app/ember/reader/PullRefreshLayout.kt` | Pull-to-refresh that leaves sideways swipes alone |
| `app/src/main/java/app/ember/reader/Updater.kt` | The in-app updater |
| `app/src/main/assets/ember.css` | The look: colours, cards, text sizes, button sizes. Colours are at the top. |
| `app/src/main/assets/ember.js` | Draws every post as the same card, decides what a tap does (open the post, hand a picture or video to the viewer, open a link), draws a post's screen and comments from Reddit's data, sends votes and comments, loads the next page of a feed, and keeps recent feeds and posts on the phone |
| `app/src/main/res/layout/activity_main.xml` | The screen layout: title bar, page area and the menu panel |
| `.github/workflows/build.yml` | The cloud build that produces and publishes `Ember.apk` |

The signing key is not in this repository. The cloud build reads it from the `SIGNING_KEY_BASE64` repository secret.
