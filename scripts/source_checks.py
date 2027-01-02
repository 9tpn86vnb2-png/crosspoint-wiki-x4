#!/usr/bin/env python3
import json,pathlib
root=pathlib.Path(__file__).resolve().parent.parent
a=(root/'device/App.jsx').read_text(); n=(root/'device/android/app/src/main/java/com/inksearch/InkSearchModule.java').read_text(); note=(root/'source/note.js').read_text()
checks={
 'no continuous-scroll widget':all(x not in a for x in ['<ScrollView','<FlatList','<WebView']),
 'no animated UI toolkit':all(x not in a for x in ['Animated.','LayoutAnimation','ActivityIndicator','TouchableOpacity']),
 'image fade explicitly disabled':'fadeDuration={0}' in a,
 'black and white interface':"'#fff'" in a and "'#000'" in a,
 'network has read/connect timeouts':'setReadTimeout(22000)' in n and 'setConnectTimeout(18000)' in n,
 'network has response byte cap':'out.size()+n>limit' in n,
 'network has elapsed-time bound':'Request timed out.' in n,
 'image pixel count is bounded':'40000000L' in n,
 'image cache is bounded':'i>=32' in n and 'trimCache(); return info(out)' in n,
 'only HTTPS accepted':'"https".equalsIgnoreCase(uri.getScheme())' in n,
 'TLS validation is not disabled':all(x not in n for x in ['TrustAll','setHostnameVerifier','setSSLSocketFactory']),
 'no Android service declared':'<service' not in (root/'device/android/app/src/main/AndroidManifest.xml').read_text(),
 'no destructive page API used':all(x not in note for x in ['replacePage','deletePage','clearPage']),
 'explicit target recheck':'await checkTarget(target);' in note,
 'native image package registered':'add(InkSearchPackage())' in (root/'device/android/app/src/main/java/com/helloworld/MainApplication.kt').read_text(),
 'SDK pinned':json.loads((root/'device/package.json').read_text())['dependencies']['sn-plugin-lib']=='0.2.5',
}
for name,ok in checks.items(): print(('PASS ' if ok else 'FAIL ')+name)
if not all(checks.values()):raise SystemExit(1)
print(f'{len(checks)} source-contract checks passed. These are not hardware behavior tests.')
