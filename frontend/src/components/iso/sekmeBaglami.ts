// Alan sayfasinin sekmesi icinde cizilen eski sayfa: kendi buyuk basligini cizmez (bkz. AlanSayfasi.tsx)
import { createContext, useContext } from "react";

export const SekmeBaglami = createContext(false);
export const useSekmeIcinde = () => useContext(SekmeBaglami);
