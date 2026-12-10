package app.sollog.journal;

import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.webkit.WebViewAssetLoader;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final int PERMISSIONS = 41;
    private PermissionRequest pendingWebPermission;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = new WebView(this);
        setContentView(webView);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        webView.addJavascriptInterface(new FileSaver(), "SOLLOGAndroid");
        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> grantCapture(request, true));
            }
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, true, false);
            }
        });
        requestNeededPermissions();
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != PERMISSIONS || pendingWebPermission == null) return;
        grantCapture(pendingWebPermission, false);
    }

    private void grantCapture(PermissionRequest request, boolean ask) {
        List<String> granted = new ArrayList<>();
        for (String resource : request.getResources()) {
            boolean video = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            boolean audio = PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (video || audio) granted.add(resource);
        }
        if (!granted.isEmpty()) {
            request.grant(granted.toArray(new String[0]));
            pendingWebPermission = null;
            return;
        }
        if (ask) {
            pendingWebPermission = request;
            requestNeededPermissions();
            return;
        }
        request.deny();
        pendingWebPermission = null;
    }

    private void requestNeededPermissions() {
        String[] base = new String[] {
            Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION
        };
        List<String> perms = new ArrayList<>();
        for (String perm : base) if (checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED) perms.add(perm);
        if (!perms.isEmpty()) requestPermissions(perms.toArray(new String[0]), PERMISSIONS);
    }

    private final class FileSaver {
        private OutputStream out;
        private Uri pendingUri;

        @JavascriptInterface
        public synchronized void begin(String name, String mime) {
            closeQuietly();
            String safe = (name == null ? "sollog.webm" : name).replaceAll("[^A-Za-z0-9._-]", "_");
            if (safe.length() > 80) safe = safe.substring(safe.length() - 80);
            String type = mime == null || mime.isEmpty() ? "video/webm" : mime;
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, type);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SOLLOG");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    pendingUri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (pendingUri == null) throw new IllegalStateException("insert");
                    out = getContentResolver().openOutputStream(pendingUri);
                }
            } catch (Exception error) {
                closeQuietly();
                toast("Export impossible.");
            }
        }

        @JavascriptInterface
        public synchronized void chunk(String data) {
            if (out == null || data == null || data.isEmpty()) return;
            try { out.write(Base64.decode(data, Base64.DEFAULT)); }
            catch (Exception error) { closeQuietly(); toast("Export interrompu."); }
        }

        @JavascriptInterface
        public synchronized void end() {
            if (out == null) return;
            try {
                out.flush();
                out.close();
                out = null;
                if (pendingUri != null) {
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(pendingUri, done, null, null);
                    pendingUri = null;
                }
                toast("Séquence copiée dans Téléchargements/SOLLOG.");
            } catch (Exception error) {
                closeQuietly();
                toast("Export impossible.");
            }
        }

        private void closeQuietly() {
            if (out != null) { try { out.close(); } catch (Exception ignored) {} out = null; }
            if (pendingUri != null) { getContentResolver().delete(pendingUri, null, null); pendingUri = null; }
        }

        private void toast(String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show());
        }
    }
}
