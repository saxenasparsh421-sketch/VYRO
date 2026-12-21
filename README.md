# VYRO

VYRO is an Android personal routine app for running, training, vegetarian meals, study time, sleep, reminders and daily notes.

## Android build

The GitHub Actions workflow builds a debug APK on every push to `main` and on manual dispatch.

## Required Google sign-in setup

The app requires Google sign-in before profile onboarding. The Credential Manager integration uses the Google Identity library.

Before distributing an APK, configure a Google Cloud project:
1. Set up the OAuth consent screen.
2. Create an Android OAuth client for package `com.vyro.tracker.debug` for the CI debug APK and register the SHA-1 of the signing certificate used by the build.
3. Create a Web application OAuth client ID.
4. Replace `YOUR_WEB_CLIENT_ID.apps.googleusercontent.com` in `app/src/main/res/values/strings.xml` with that Web client ID.
5. Rebuild and test sign-in on a real Android device with Google Play services.

The Google account sign-in identifies the profile in this app. This repository build stores profile and activity data locally; it does not claim cloud backup or cross-device sync.

## Visual identity

The app uses the original VYRO artwork for its in-app brand and adaptive Android launcher icon. Home, Training, Diet and Study have distinct muted accent treatments while sharing typography and layout.

## Daily planning

- Study tracking records one combined daily total, not subject-wise hours.
- Food entries are selected by main meal, dal/protein, sabzi and sides for each meal slot.
- Tomorrow's proposal rotates from the food choices actually logged today. It is not generated from a random weekday template and must be reviewed before approval.
