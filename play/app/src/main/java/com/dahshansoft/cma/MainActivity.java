package com.dahshansoft.cma;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * CMA بالعربي — نسخة Google Play (Dahshan Soft)
 * التطبيق صفحة HTML داخل WebView، والشراء عبر Google Play Billing.
 * المنتج في Play Console: منتج لمرة واحدة (One-time product) رقمه cma_lifetime
 */
public class MainActivity extends Activity implements PurchasesUpdatedListener {

    static final String PRODUCT_ID = "cma_lifetime";

    private WebView web;
    private BillingClient billing;
    private ProductDetails product;
    private boolean billingReady = false;
    private boolean pageReady = false;
    private final List<String> pendingJs = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0b1f3a"));
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        // حتى لا يختفي المحتوى تحت شريط الحالة وشريط التنقل (Android 15+)
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setTextZoom(100);
        web.addJavascriptInterface(new PlayBridge(), "CMAPlay");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("http") || u.startsWith("whatsapp") || u.startsWith("mailto")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); } catch (Exception ignored) { }
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                pageReady = true;
                for (String js : pendingJs) web.evaluateJavascript(js, null);
                pendingJs.clear();
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        setContentView(root);

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl("file:///android_asset/index.html");

        setupBilling();
    }

    /* ===================== Google Play Billing ===================== */

    private void setupBilling() {
        billing = BillingClient.newBuilder(this)
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        billing.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    billingReady = true;
                    queryProduct();
                    checkPurchases(false);
                }
            }

            @Override
            public void onBillingServiceDisconnected() {
                billingReady = false;
            }
        });
    }

    private void queryProduct() {
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(
                        QueryProductDetailsParams.Product.newBuilder()
                                .setProductId(PRODUCT_ID)
                                .setProductType(BillingClient.ProductType.INAPP)
                                .build()))
                .build();
        billing.queryProductDetailsAsync(params, (r, result) -> {
            List<ProductDetails> list = result.getProductDetailsList();
            if (r.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null && !list.isEmpty()) {
                product = list.get(0);
                ProductDetails.OneTimePurchaseOfferDetails o = product.getOneTimePurchaseOfferDetails();
                if (o != null) js("onPlayPrice(" + JSONObject.quote(o.getFormattedPrice()) + ")");
            }
        });
    }

    private void launchPurchase() {
        if (!billingReady || product == null) {
            js("onPlayError(" + JSONObject.quote("متجر Google Play غير متاح الآن، تأكد من الإنترنت وحاول مجددًا") + ")");
            if (billingReady) queryProduct();
            return;
        }
        BillingFlowParams.ProductDetailsParams.Builder b =
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product);
        List<ProductDetails.OneTimePurchaseOfferDetails> offers = product.getOneTimePurchaseOfferDetailsList();
        if (offers != null && !offers.isEmpty() && offers.get(0).getOfferToken() != null) {
            b.setOfferToken(offers.get(0).getOfferToken());
        }
        BillingFlowParams flow = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(b.build()))
                .build();
        billing.launchBillingFlow(this, flow);
    }

    @Override
    public void onPurchasesUpdated(BillingResult r, List<Purchase> purchases) {
        int code = r.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) handlePurchase(p);
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            checkPurchases(true);
        } else if (code != BillingClient.BillingResponseCode.USER_CANCELED) {
            js("onPlayError()");
        }
    }

    /** يرجع true إذا كان الشراء مكتملًا */
    private boolean handlePurchase(Purchase p) {
        if (!p.getProducts().contains(PRODUCT_ID)) return false;
        if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
            if (!p.isAcknowledged()) {
                // يجب تأكيد الشراء خلال 3 أيام وإلا يُسترد المبلغ تلقائيًا
                billing.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder()
                        .setPurchaseToken(p.getPurchaseToken()).build(), ar -> { });
            }
            js("onPlayPurchased()");
            return true;
        }
        if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) js("onPlayPending()");
        return false;
    }

    private void checkPurchases(boolean manual) {
        if (!billingReady) {
            if (manual) js("onPlayError(" + JSONObject.quote("متجر Google Play غير متاح الآن، تأكد من الإنترنت وحاول مجددًا") + ")");
            return;
        }
        billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.INAPP).build(), (r, list) -> {
            if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
            boolean owned = false;
            for (Purchase p : list) if (handlePurchase(p)) owned = true;
            if (!owned) {
                if (manual) js("onPlayError(" + JSONObject.quote("لا يوجد شراء سابق على حساب Google هذا") + ")");
                else js("onPlayNotOwned()");
            }
        });
    }

    /** واجهة يستدعيها التطبيق من JavaScript: CMAPlay.buy() و CMAPlay.restore() */
    private class PlayBridge {
        @JavascriptInterface
        public void buy() { runOnUiThread(MainActivity.this::launchPurchase); }

        @JavascriptInterface
        public void restore() { runOnUiThread(() -> checkPurchases(true)); }
    }

    /* ===================== أدوات ===================== */

    private void js(String code) {
        runOnUiThread(() -> {
            String safe = "try{" + code + "}catch(e){}";
            if (pageReady) web.evaluateJavascript(safe, null);
            else pendingJs.add(safe);
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (billingReady) checkPurchases(false);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (billing != null) billing.endConnection();
        super.onDestroy();
    }
}
