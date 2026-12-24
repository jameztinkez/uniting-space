package io.github.jameztinkez.unitingspace;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Shows the game, and does what a web page inside an app cannot: keep files, leave the screen on, and go back. */
public class MainActivity extends Activity {
    /** Every saved game belongs to this address, so changing it would lose them all. */
    private static final String HOME = "https://" + WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final int SAVE = 1;
    private static final int OPEN = 2;

    private WebView view;
    /** The page's question for a file, until it has an answer. */
    private ValueCallback<Uri[]> asked;
    /** A file waiting for somewhere to go, and where to say how it went. */
    private String text;
    private JavaScriptReplyProxy reply;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        hideBars();
        showGame();
    }

    private void showGame() {
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        view = new WebView(this);
        view.setBackgroundColor(getColor(R.color.space));
        view.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The gauges and buttons are laid out to fit, and would not at any other size.
        settings.setTextZoom(100);

        WebViewAssetLoader files = new WebViewAssetLoader.Builder().addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                return files.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) {
                Uri to = request.getUrl();
                if (WebViewAssetLoader.DEFAULT_DOMAIN.equals(to.getHost())) return false;
                // Anywhere else opens in the browser.
                if ("https".equals(to.getScheme())) open(new Intent(Intent.ACTION_VIEW, to));
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView web, RenderProcessGoneDetail detail) {
                // Short of memory, usually. The game was saved, so it carries on from there.
                web.destroy();
                showGame();
                return true;
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView web, ValueCallback<Uri[]> answer, FileChooserParams params) {
                if (asked != null) asked.onReceiveValue(null);
                asked = answer;
                // Many apps don't know that a saved game is JSON, so any file can be picked, and the game checks it.
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                if (!openFor(pick, OPEN)) {
                    asked.onReceiveValue(null);
                    asked = null;
                }
                return true;
            }
        });
        // Only the game's own pages can talk to the app.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "androidApp", Set.of(HOME), (web, message, origin, isMain, answer) -> {
                try {
                    hear(new JSONObject(String.valueOf(message.getData())), answer);
                } catch (JSONException e) {
                    // Not something the game would say.
                }
            });
        }
        setContentView(view);
        view.loadUrl(HOME + "/index.html");
    }

    private void hear(JSONObject said, JavaScriptReplyProxy answer) throws JSONException {
        switch (said.getString("ask")) {
            case "awake" -> {
                if (said.getBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            case "save" -> {
                text = said.getString("text");
                reply = answer;
                Intent place = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json").putExtra(Intent.EXTRA_TITLE, said.getString("name"));
                if (!openFor(place, SAVE)) answerSave("failed");
            }
            default -> { }
        }
    }

    private void answerSave(String how) {
        if (reply != null) reply.postMessage(how);
        reply = null;
        text = null;
    }

    private void open(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // Nothing here can show it.
        }
    }

    private boolean openFor(Intent intent, int request) {
        try {
            startActivityForResult(intent, request);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri file = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == OPEN && asked != null) {
            asked.onReceiveValue(file == null ? null : new Uri[] { file });
            asked = null;
        } else if (request == SAVE && text != null) {
            answerSave(file == null ? "cancelled" : write(file, text) ? "saved" : "failed");
        }
    }

    private boolean write(Uri file, String words) {
        try (OutputStream out = getContentResolver().openOutputStream(file, "wt")) {
            if (out == null) return false;
            out.write(words.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (IOException | SecurityException e) {
            return false;
        }
    }

    /** The game closes whatever is open, or pauses. With nothing left to close, the app goes away, and waits. */
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        view.evaluateJavascript("window.goBack ? window.goBack() : null", (did) -> {
            if ("true".equals(did)) return;
            if ("null".equals(did) && view.canGoBack()) view.goBack();
            else moveTaskToBack(true);
        });
    }

    private void hideBars() {
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.systemBars());
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        // They come back with a keyboard or another window.
        if (focused) hideBars();
    }

    @Override
    protected void onPause() {
        super.onPause();
        view.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        view.onResume();
    }

    @Override
    protected void onDestroy() {
        view.destroy();
        super.onDestroy();
    }
}
