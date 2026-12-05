# Application Android « Caisse Massagui » (caisse ZCS Z108)

Ouvre la vraie caisse (`/pos`, connexion demandée la première fois) en plein écran ; l’écran client charge `/ecran-client`. La démo reste à `/demo.html`. Elle ajoute ce que Chrome ne peut pas faire sur la caisse :

- **Écran client** : le panier s'affiche sur le 2e écran de la caisse (Android `Presentation`), dès l'ouverture.
- **Imprimante intégrée** : les reçus sortent sur l'imprimante 58 mm de la caisse (kit SmartPos de ZCS).

Le site parle à l'application par l'objet JavaScript `AndroidPos` (`showCustomer`, `updateCart`, `printPng`, `info`).

## Compiler

```bash
./fetch-zcs-sdk.sh            # copie le kit ZCS (non versionné) dans app/libs et app/src/main/jniLibs
echo "sdk.dir=$ANDROID_HOME" > local.properties
gradle assembleRelease        # Gradle 8.14, JDK 17+, Android SDK 34
```

L'APK sort dans `app/build/outputs/apk/release/app-release.apk` (signé avec une clé de test).

Le kit ZCS vient du paquet public `zcs_sdk_plugin` (pub.dev). Pour la production, demandez le kit officiel au vendeur ZCS.
