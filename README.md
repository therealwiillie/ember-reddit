# Ember

A personal Reddit client for Android: a fast, clean, dark way to read Reddit, built on old Reddit. It is a hobby project, free, and not on the Play Store. It is not made by or affiliated with Reddit.

## Install Ember

**What you need**

- An Android phone (Android 8 or newer). There is no iPhone version.
- Your own Reddit account. Old Reddit can only be used while logged in, so Ember asks you to log in when it first opens.

**How to install**

1. On your phone, open **https://github.com/therealwiillie/ember-reddit/releases/latest**
2. Scroll down to **Assets** and tap **Ember.apk**. Your browser may warn that the file could be harmful, because it is an app from outside the Play Store. Tap **Download anyway**.
3. Open the downloaded file. The first time, Android asks whether your browser may install apps. Tap **Settings**, switch on **Allow from this source**, then go back.
4. Tap **Install**.
5. Google Play Protect may say it doesn't recognise the app. That is normal for any app not on the Play Store. Tap **More details**, then **Install anyway**. If it offers to scan the app, you can let it.
6. Open Ember and log in on Reddit's own login page.

**Your login is safe.** You type your username and password into Reddit's own login page, shown inside the app. Ember never sees or stores your password, and it has no server of its own, so your account stays between you and Reddit. You can log out any time in Settings.

**It updates itself.** When a new version comes out, Ember fetches small changes by itself and shows **Update available** for bigger ones. You never need to come back here to update.

All the code is in this repository, so anyone can see exactly what the app does.

Ember is a small Kotlin app that shows `old.reddit.com` in WebViews and restyles it with its own CSS and JavaScript: a true-black background, every post drawn as the same small card, and a slide-out menu on the left as the only navigation. r/all and Home stay loaded in the background so switching between them is instant. Old Reddit can only be used with an account, so with nobody logged in Ember opens on its login screen: its name, one line, and Reddit's own login page underneath, in the theme's colours. You log in on that page. There is no Reddit API key and no server, and the app never sees or stores your password. Only the WebView's own cookies keep you logged in.

## Getting around

- Open the menu with the button at the top left, or swipe right starting anywhere on the left half of the screen.
- The top of the menu has Inbox, Profile and Settings, then a box that filters your subreddits and jumps to any subreddit by name. The list below it runs Defaults, Multireddits (when you have some), Favourites, Subscriptions. Favourites and subscriptions show each subreddit's icon (a coloured letter where it has none); the icons arrive with the subscription list and are kept on the phone.
- Press and hold a star to make a subreddit a favourite, or to undo it. A quick tap on a star does nothing. Favourites are kept for each account separately.
- Your subscriptions, their icons and your multireddits are fetched in the background right after you log in, and again at most once a day. It carries on whatever you open meanwhile, and if it fails it tries again by itself a little later. The line under **Subscriptions** shows a turning circle while it runs, or the reason it failed. Pull down inside the menu, or tap that line, to try again at once.
- Search and Submit are at the top right. Inside a subreddit, Search looks in that subreddit unless you switch on "Search all of Reddit", and Submit starts a post there. Submit is hidden on All, Home, Popular and multireddits.
- Inside a subreddit, or on any post, swipe in from the middle of the right edge for the subreddit's panel: its icon, name and title, members, how many are online and when it was created, a Subscribe or Unsubscribe button and a star (the same favourites as the menu's), its short description with the full sidebar folded under **More**, its **Rules** (fetched only when you open that section), and links to its wiki, its moderators and a message to them. The details are fetched the first time you open the panel and kept on the phone for a day. It closes with a clear sideways swipe, a tap outside it, or Back; scrolling up and down inside it never closes it.
- Feeds load the next page by themselves as you get near the end, one page at a time. If Reddit refuses, loading stops and a "Try again" button appears.
- Tap a thumbnail to open the picture, gallery or Reddit video full screen. Pinch or double-tap to zoom, drag to move around, swipe sideways through a gallery (the counter shows "2 / 5"). Tap the picture or video once, swipe up or down, press Back or tap the cross to close; you return to exactly where you were. Videos play with sound, with play/pause, a seek bar and a mute button; the mute choice is remembered. The download button shows how far the download has got and can be tapped again to cancel; it saves the picture, GIF or video (with its sound) to the phone's gallery, in Pictures/Ember or Movies/Ember. YouTube and other links open in their own app or the browser.
- Tap anywhere else on a card to open the post. The card appears at once and the comments fill in underneath; the feed stays loaded below, so Back is instant and returns to the same place. AutoModerator's comments start folded; tap the top line of any comment to fold or unfold it. "Add a comment" and Reply open a text box with a Post button. Under a comment or a written post of your own are **Edit** (the text opens in place, with Save and Cancel) and **Delete** (asks first). The screen changes only once Reddit has accepted the change.
- Feeds and posts you opened recently are kept on the phone, so they show at once and are then brought up to date quietly. Settings has **Clear cache**, and **Fast loading** to switch this way of loading off. Settings > Diagnostics shows how long recent pages took. **Save a sample of this page**, under it, saves what Reddit sent for the page behind Settings to a text file you choose, with your user name replaced by SAMPLE_USER and Reddit's keys, tokens and email addresses taken out, so it can be shared to help test Ember. Ember never uploads it, and it is not offered on the inbox, messages, preferences or login pages.
- The up arrow turns orange and the down arrow blue only once Reddit has accepted the vote. Tap the same arrow again to take the vote back.
- A link to a picture or a GIF in a comment, a post's text, a person's comments or the inbox is shown as the picture itself, small (Reddit's own pictures, Giphy, Tenor, Imgur, and any address that ends in a picture file). A bare address is replaced by the picture; a link with words keeps its words with the picture under the paragraph. Nothing is fetched until it is about to scroll into view, GIFs move only while on screen and never have sound, and a tap opens the full-screen viewer. Videos with sound (Redgifs, Streamable, YouTube) stay links. A picture that will not load gives the link back.
- Comments always open in **Top** order, whatever the subreddit or your Reddit account prefers. The button above the comments shows the order in use and offers Best, New, Controversial, Old and Q&A for that post only.
- A post that links outside Reddit shows the site's name (for example `youtube.com`) beside its type label.
- A person's profile is drawn by Ember: their posts as the usual cards, their comments in the same style as comments on a post, each under a line naming the subreddit and post. **Context**, or a tap on the comment, opens it in its conversation: the comments it answered above it, its replies below, and a bar with **View all comments**. **Thread**, or a tap on the post's title, opens the whole post. Swipe in from the right edge of a profile for their karma and account age, with Send a message, Follow and Block. Your own profile has Saved, Upvoted, Downvoted and Hidden tabs.
- Search has a Sort button (Relevance, Top, New, Comments), a time button, switches for "Only in r/…" and "Include NSFW", folded "Search tips", and matching subreddits and people above the posts. More results load as you scroll.
- The inbox is drawn by Ember too: replies and mentions as comments under the post they are on, private messages in the same frame, each with a Reply button. Replies and mentions have **Context** and **Thread** too. Unread ones are marked with a coloured edge. **Mark all as read** is on the All and Unread tabs. Opening it marks your messages as read, as Reddit's own inbox does. Writing a new message (also from **Send a message** on a profile) uses a form in the same style.
- Your own profile's panel has **Blocked users**, which opens Reddit's list of the people you have blocked.
- Pages do not zoom with a pinch or a double tap. Zoom is in the full-screen picture viewer only.
- Settings has twenty-one colour themes.
- **Feed layout** in Settings switches feeds, search results and the posts on profiles between **Cards** and **Compact**, which fits about twice as many posts on the screen. It changes at once, in place.
- The title of a post you have opened is dimmed, whether you opened its comments or its picture, video or link. This lasts until Android closes the app.
- NSFW thumbnails are shown as they are, with a small NSFW label. **Blur NSFW thumbnails** in Settings blurs them in feeds and on the post; a tap still opens the picture unblurred. Spoilers are always blurred.
- Subreddits you do not want in r/all and Popular can be hidden from those two feeds: press and hold one of their posts there, tap **Hide from All** in the subreddit's panel, or add a name under **Hidden from All** in Settings, where it can also be taken off again. Everywhere else they show as usual. The list is kept for each account. Ember leaves the posts out itself and never asks Reddit for extra pages to replace them; a line at the end of the feed says how many were left out.
- **Export my setup** in Settings saves your favourites and hidden subreddits (for each account), theme, feed layout, folded menu sections and switches to one file; **Import my setup** reads such a file and shows what it will change first. The file never holds passwords, cookies or anything else about your login.
- Logging out (Settings), or Reddit ending your login, returns to the login screen and clears the saved feeds, posts and subreddit list from the phone, so one account's content never shows under another.
- If Reddit one day sends something Ember cannot read for one of the screens it draws itself (a feed, a post, a profile, search, the inbox), Ember shows Reddit's own page for it instead, with a small "Showing Reddit's page" note, and writes what went wrong to Settings > Diagnostics. Only that kind of screen is affected, and a look update can mend it without a new install.

The design is original. No code or assets come from any other Reddit app.

## How updates work

Every change pushed to the `main` branch is built by GitHub Actions and published as a release. The app checks for a newer release when you open it.

- If only the look changed (`ember.css`, `ember.js`), the app downloads the new files and uses them straight away. Nothing to install.
- If the app's own code changed, the app shows **Update available**. Tap **Update** and confirm Android's question.

To check by hand: open the menu, tap **Settings**, then **Check for updates**, then **Check now**. The same screen shows which version you are on.

The version number (such as 1.6) lives in `version.txt` and is raised with every update.

## Where things are

| File | What it does |
| --- | --- |
| `app/src/main/java/app/ember/reader/MainActivity.kt` | The app: the pages, login cookies, back button, pull-to-refresh, settings, which links open in other apps |
| `app/src/main/java/app/ember/reader/SideMenu.kt` | The slide-out menu: multireddits, favourites, subscriptions, the subreddit search box |
| `app/src/main/java/app/ember/reader/InfoPanel.kt` | The panel on the right about the current subreddit: icon, numbers, Subscribe button, star, description, rules and links |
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
| `app/src/main/java/app/ember/reader/LoginScreen.kt` | The login screen shown while nobody is logged in, around Reddit's own login page |
| `app/src/main/java/app/ember/reader/Helper.kt` | A page that is never shown, for work that belongs to no page on screen: your subreddit list, checking the login, logging out |
| `app/src/main/java/app/ember/reader/SubsLoader.kt` | Fetches your subscriptions, icons and multireddits step by step, with retries |
| `app/src/main/java/app/ember/reader/FeedLayout.kt` | The two feed layouts, as Settings, the pages and a setup file name them |
| `app/src/main/java/app/ember/reader/HiddenList.kt`, `HiddenNames.kt`, `HiddenDialog.kt` | The subreddits hidden from All: kept for each account, how a name is read, and the list in Settings |
| `app/src/main/java/app/ember/reader/Setup.kt` | The file written by "Export my setup" and read by "Import my setup" |
| `app/src/main/java/app/ember/reader/Sample.kt` | The file written by "Save a sample of this page" (Settings > Diagnostics) |
| `app/src/main/assets/ember.css` | The look: colours, cards, text sizes, button sizes. Colours are at the top. |
| `app/src/main/assets/ember.js` | Draws every post as the same card, decides what a tap does (open the post, hand a picture or video to the viewer, open a link), draws a post's screen and comments from Reddit's data, sends votes and comments, loads the next page of a feed, and keeps recent feeds and posts on the phone |
| `app/src/main/res/layout/activity_main.xml` | The screen layout: title bar, page area and the menu panel |
| `.github/workflows/build.yml` | The cloud build that produces and publishes `Ember.apk` |

The signing key is not in this repository. The cloud build reads it from the `SIGNING_KEY_BASE64` repository secret.
