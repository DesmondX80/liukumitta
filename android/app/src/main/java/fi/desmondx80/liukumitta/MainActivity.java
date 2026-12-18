package fi.desmondx80.liukumitta;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Natiivi kiihtyvyysanturi suurella näytteistystaajuudella
        registerPlugin(AccelPlugin.class);
        super.onCreate(savedInstanceState);
        // Näyttö pysyy päällä mittauksen aikana
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
