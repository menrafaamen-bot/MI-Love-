MI Connected Prototype 0.3
- Firebase Email/Password Authentication.
- Creates users/{uid} private profile in Firestore.
- Pair invitations, shared chat, memories/uploads and multiplayer sync are NOT implemented yet.
- Publish firestore.rules in Firestore Rules before testing. Only a signed-in user can access their own profile; all other collections are denied.
- Open index.html from HTTPS hosting. Some mobile browsers block ES modules opened via file://.
- Never share service-account private keys or passwords. The Firebase web apiKey is a client identifier; access is controlled by Authentication and Firestore Rules.
