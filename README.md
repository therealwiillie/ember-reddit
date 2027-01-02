# Ember

A fast, clean, dark Reddit app for Android, built on old Reddit. It is a personal hobby project: free, with no ads of its own, and not on the Play Store. It is not made by or affiliated with Reddit.

- **Every feed looks the same**: small, tidy post cards, or a compact list that fits about twice as many posts.
- **Pictures, galleries and videos open full screen**, with sound, zoom and a download button.
- **Sixty-one colour themes**, from plain black to ones inspired by films, TV series, anime and video games.
- **Made for swiping**: a menu on the left, details about the subreddit on the right, and a swipe to go back.
- **Hide subreddits you don't want** from r/all and Popular.
- **No API key, no server, no tracking of its own.** You log in on Reddit's own page.

[Install it](#install-ember) · [What it can do](#what-ember-can-do) · [What changed in each version](CHANGELOG.md)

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

### Ember Beta, for trying things early

New versions are tried in a second app first, **Ember Beta**. It installs next to Ember as an app of its own, with its own login and settings and a BETA badge on its icon, and it never changes Ember. Its versions are marked **Pre-release** on the [releases page](https://github.com/therealwiillie/ember-reddit/releases), and they **may be broken**. If you just want Ember, you don't need it.

To try it, open the newest one marked Pre-release there, tap **Ember-Beta.apk** under Assets, and go on as above. From then on it updates itself to each new test version. "Export my setup" in one of the two apps and "Import my setup" in the other brings your favourites and settings over.

## What Ember can do

### Getting around

- **The menu** opens with the button at the top left, or with a swipe to the right from anywhere on a feed. It has Inbox, Profile and Settings, a box that finds a subreddit by name, then All, Home and Popular, your multireddits, your favourites and your subscriptions.
- **Favourites**: press and hold a star to add a subreddit, or to take it off again. A quick tap on a star does nothing, so it can't happen by accident.
- **Going back**: inside a post, or on any page you opened from another one, the same swipe to the right goes back. You return to the place you left.
- **The panel on the right**: inside a subreddit or a post, swipe in from the middle of the right edge for the subreddit's numbers, description, rules and links, with a Subscribe button. On a person's profile the panel shows their karma and account age, with Send a message, Follow and Block.
- **Search and Submit** are at the top right. Inside a subreddit, Search looks only there unless you switch on "Search all of Reddit", and Submit starts a post there.
- Two small, see-through tabs sit in the bottom corners and always keep still. **Back to top** is on the side of the thumbnails; a tap on the title does the same.
- **For either hand**: hold the tab in the other corner for a moment to move the thumbnails to the left of every post, or back to the right. "Back to top" moves with them.

### Feeds

- r/all, Home, Popular, every subreddit and every multireddit are drawn in the same way. More posts load by themselves as you near the end.
- **Feed layout** in Settings switches between **Cards** and **Compact**.
- **Hidden from All**: press and hold a post in r/all or Popular to keep its subreddit out of those two feeds. The subreddit's panel has the same button, and Settings has the whole list. Everywhere else the subreddit shows as usual.
- The title of a post you have opened is dimmed, whether you opened its comments, picture, video or link. So is every other post of the same picture, video or link, wherever it was posted. This is kept until you clear the cache with "What I have read" ticked. The list of what you opened stays on your phone.
- **The eye** at the top of a feed hides the posts you have read, in every feed, and shows them again. A post you open while it is on stays where it is until you refresh.
- Spoilers are always blurred. NSFW thumbnails show with a small label, and **Blur NSFW thumbnails** in Settings blurs them too.

### Pictures and videos

- Tap a thumbnail to open it full screen. Pinch or double-tap to zoom, and swipe sideways through a gallery.
- Tap once to hide the buttons, and again to bring them back. Swipe up or down, press Back or tap the cross to close.
- Videos play with sound and have play/pause, a seek bar and a mute button that remembers your choice.
- A video takes the phone's sound only while it plays aloud, and hands it back when it ends or closes, so music or a video in another app can carry on. A muted or silent one never interrupts anything.
- The download button saves the picture, GIF or video (with its sound) to the phone's gallery.
- Imgur, Redgifs, Streamable, Giphy and Tenor links open in the same viewer. Other links open in their own app or your browser.
- **YouTube** videos open in the YouTube app. Under **YouTube links** in Settings you can choose **Inside Ember** instead: they then play in YouTube's own small player over the page you are on, with YouTube's buttons and adverts and an "Open in YouTube app" button beside it. Playlists, channels and videos that may not be played outside YouTube still open in the YouTube app.

### Posts and comments

- Comments open in **Top** order. The button above them changes the order for that post.
- Tap the arrow on a comment to fold it, and tap a folded comment to open it. AutoModerator, pinned moderator comments and moderator bots start folded.
- **Load more replies** adds the missing replies in place, under the comment they answer.
- Pictures and GIFs in comments show as small pictures. Tap one to see it full screen.
- You can vote, reply, save and share, and edit or delete what you wrote yourself. An arrow only changes colour once Reddit has accepted the vote.
- **New posts** can be text, a link, or a picture or video, with flair and the subreddit's rules on the same screen.

### Profile, inbox and search

- Your own profile has your posts and comments, and tabs for Saved, Upvoted, Downvoted and Hidden.
- The inbox shows replies, mentions and private messages, each with a Reply button. Unread ones have a coloured edge. Opening the inbox marks them as read, as Reddit's own does.
- **Context** opens a comment inside its conversation, and **Thread** opens the whole post. Both are on inbox replies and on the comments of a profile.
- Search can be sorted and limited by time, and shows matching subreddits and people above the posts.

### Settings

- **Theme**: sixty-one to choose from, each with a small preview, on four tabs: films, TV series, anime and video games. A small sun marks the light ones. Tap one and the app changes at once, so you can try one after another. Some themes also have arrows, a sign for favourites and a quiet background of their own; **Theme decorations** turns those off and leaves the colours.
- **Fast loading** shows feeds and posts you opened recently from a copy on the phone, then brings them up to date.
- **Clear cache** removes those copies. It can also forget what you have read, so that every dimmed title looks new again.
- **YouTube links** open in the YouTube app or inside Ember, whichever you choose.
- **Send feedback** sends a comment to Ember's maker. You see everything that is sent: your own words, and one line with the version of Ember, the version of Android and the theme, which you can change or clear. It goes to a form on Google Forms, without your name, and nothing is ever sent by itself. Because nobody knows who wrote it, you won't get an answer.
- **What changed** lists what was new in every version, with the one you have marked.
- **Export my setup** saves your favourites, hidden subreddits, theme and switches to one file, and **Import my setup** reads it back. The file never holds anything about your login.
- **Diagnostics** and **Save a sample of this page** help find out why something looks wrong. A sample has your name, email address and login keys taken out, and Ember never uploads it.
- **Log out** returns to the login screen and clears the saved feeds, posts and subreddit list from the phone.

## How it works

Ember is a small Kotlin app that shows `old.reddit.com` in WebViews and redraws it with its own CSS and JavaScript. The menu, the panels, the full-screen viewer, Settings and the login screen are the app's own.

- **Login.** Only the WebView's own cookies keep you logged in, as in a browser.
- **Going easy on Reddit.** Feeds load one page at a time, automatic loading has limits, and Ember stops and shows a "Try again" button if Reddit refuses. The inbox is never opened in the background.
- **YouTube.** Nothing is loaded from YouTube until you tap a video, and only if you chose to watch inside Ember. The player is YouTube's own, in its more private form (youtube-nocookie.com), and [YouTube's Terms of Service](https://www.youtube.com/t/terms) and [Google's Privacy Policy](https://policies.google.com/privacy) apply to it.
- **When Reddit changes something.** If Ember can't read what Reddit sends for a screen, it shows Reddit's own page there instead, with a small note.

The design is original. No code or assets come from any other Reddit app.

## How updates work

The app checks for a newer [release](https://github.com/therealwiillie/ember-reddit/releases) when you open it.

- If only the look changed (`ember.css`, `ember.js`), the app downloads the new files and uses them straight away. Nothing to install.
- If the app's own code changed, the app shows **Update available**. Tap **Update** and confirm Android's question.

After an update, a small note says what is new, with a button to the list of every version. To check by hand, open the menu, tap **Settings**, then **Check for updates**, then **Check now**. Settings also shows which version you are on.

Ember Beta does all of this in the same way, with releases of its own. Ember asks GitHub only for the latest release, which is never a test version, and everything else about the two kinds differs too:

| | Ember | Ember Beta |
| --- | --- | --- |
| The app, to Android | `app.ember.reader` | `app.ember.reader.beta` |
| Version | `1.33` | `1.33 beta 2` |
| Release on GitHub | `build-97`, a normal release | `beta-97`, a pre-release |
| Files | `Ember.apk`, `ember.css`, `ember.js` | `Ember-Beta.apk`, `ember-beta.css`, `ember-beta.js` |
| Comes from | the branch `main` | the branch `beta` |

### From a change to a live version

Nothing is published from a side branch, and nothing reaches Ember that was not in Ember Beta before.

1. **Work** on a side branch made from `beta`. Each push builds both apps and runs every check, and publishes nothing.
2. **A beta**: move `beta` to that commit (`git push origin <commit>:refs/heads/beta`). GitHub Actions builds both apps once, from the one commit, and publishes only Ember Beta. The Ember made in the same run is kept with it, unpublished. If the beta is not good, the mend is simply the next beta.
3. **Going live**: move `main` to the very commit of the beta that was tried:

   ```
   git fetch origin --tags
   git push origin "$(git rev-list -n1 beta-97)":refs/heads/main
   ```

   Nothing is built for this. The Ember that was made together with that beta is fetched, compared with the fingerprints written down on the beta's page, and published as `build-97`. A commit that never was a beta is refused.

`tools/release.py` does the publishing and explains how it makes sure of this. The two apps hold the same code to the last byte; `tools/same_code.py` stops a build where they don't. A beta can go live for 90 days, which is how long GitHub keeps the files of a build; after that, publish the same commit as a beta again.

Push one beta at a time, and the next when that one is out. If anything ever goes onto `main` by another way (a correction in this file, say), bring it into `beta` before the next beta.

### For each new version

1. Raise the number in `version.txt`. This is the version it will be when it goes live; the betas on the way there are numbered by themselves.
2. Write the version's own entry at the top of [CHANGELOG.md](CHANGELOG.md): what changed, in a few plain lines, and an "In short:" line for the small note. Give the version before it its build number, which is in the name of its release.
3. Run `python3 tools/changelog.py`. It copies the list into `ember.js`, where the app finds it.

That one file is where all the words come from: the note after an update, **What changed** in Settings, and the release page. A build without an entry for its version, or with a copy that says something else, stops with a message.

All betas of a version share its one entry. It is written for the people who get the version once it is live, and may be improved from one beta to the next. Betas are never entries of their own.

## Where things are

The app's code is in `app/src/main/java/app/ember/reader/`:

| File | What it does |
| --- | --- |
| `MainActivity.kt` | The app itself: the pages, login cookies, Back, and which links open in other apps |
| `SideMenu.kt`, `SubsLoader.kt`, `IconStore.kt` | The menu, and fetching your subscriptions, multireddits and icons for it |
| `InfoPanel.kt`, `UserPanel.kt`, `EmberDrawerLayout.kt` | The panels on the right, for a subreddit and for a person, and the swipes that open and close them |
| `MediaViewer.kt`, `ZoomImageView.kt`, `ViewerDragLayout.kt`, `SharpDecoder.kt`, `Frost.kt` | The full-screen viewer: the player (Media3 ExoPlayer), zoom, swipe to close, sharp originals and the frosted background |
| `hosts/` | Finding the picture or video behind Imgur, Redgifs, Streamable, Giphy and Tenor links |
| `SoundKeeper.kt`, `CarryOn.kt` | When a video takes the phone's sound, and how another app carries on afterwards |
| `VideoShape.kt` | Shows a video only once its shape is known |
| `TubePlayer.kt`, `TubeLink.kt`, `TubeLayout.kt`, `TubeErrors.kt`, `YouTubeChoice.kt` | YouTube videos inside Ember: YouTube's player, reading links, where things go on the screen. Its page is `assets/youtube.html` |
| `MediaSaver.kt` | Downloads to the gallery, joining a Reddit video's picture and sound into one file |
| `Themes.kt` | Every theme's colours |
| `Touches.kt`, `TouchDrawables.kt` | What some themes have of their own besides colours: arrows, the sign for favourites, a background |
| `ThemePicker.kt`, `ThemeShelf.kt` | The page in Settings to choose a theme, and how it is laid out |
| `SettingsScreen.kt`, `Dialogs.kt`, `ClearDialog.kt`, `FeedLayout.kt` | Settings, the app's pop-up questions, and the two feed layouts |
| `Feedback.kt`, `FeedbackDialog.kt` | Send feedback: what is sent, where to, and the box to write in |
| `Changes.kt`, `ChangesList.kt` | What changed in every version: reading the list, and showing it in Settings |
| `ReadMarks.kt`, `ReadList.kt`, `ReadStore.kt` | What you have opened, kept for each account on the phone until you clear it |
| `HideRead.kt`, `ThumbSide.kt` | The eye that hides read posts, and the side the thumbnails are on |
| `HiddenList.kt`, `HiddenNames.kt`, `HiddenDialog.kt` | The subreddits hidden from All |
| `Setup.kt`, `Sample.kt` | The setup file, and the page sample |
| `LoginScreen.kt`, `Helper.kt` | The login screen, and a page that is never shown, for checking the login and logging out |
| `BackSwipe.kt`, `PullRefreshLayout.kt` | The swipe that goes back, and pull-to-refresh |
| `Updater.kt`, `Edition.kt` | The in-app updater, and what it does differently in Ember Beta |

Everything else:

| Place | What it does |
| --- | --- |
| `app/src/main/assets/ember.js` | Draws feeds, posts, comments, profiles, search and the inbox, and sends votes, comments and posts |
| `app/src/main/assets/ember.css` | The look of the pages: cards, text sizes, buttons |
| `app/src/main/res/` | The app's own layouts, icons and colours |
| `app/src/beta/res/` | Ember Beta's name and icon, all that is its own |
| `tools/pagetest/` | Checks the pages in a browser against a stand-in for Reddit |
| `tools/hosttest/` | Checks the app code that needs no phone, such as the links to other sites and the setup file |
| `tools/check_themes.py` | Checks that every theme is readable |
| `tools/changelog.py`, `tools/check_news.py`, `tools/test_news.py` | Copy `CHANGELOG.md` into the app, stop a build that does not say what is new, and check that it would |
| `tools/release.py` | Publishes betas, and makes a beta live |
| `tools/release_notes.py` | Writes the text of each release page from `CHANGELOG.md` |
| `tools/same_code.py` | Checks that Ember and Ember Beta hold the same code |
| `tools/test_release.py`, `tools/updatertest/` | Check who gets which update, on a made-up GitHub, with the updater of every version that was ever published |
| `tools/icon/` | The drawings of the two apps' icons, and the script that makes every size of them |
| `.github/workflows/build.yml` | The cloud build that makes, checks and publishes the two apps |

The signing key is not in this repository. The cloud build reads it from the `SIGNING_KEY_BASE64` repository secret.
