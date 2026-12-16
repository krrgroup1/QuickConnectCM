package com.quickconnect.cm

import com.quickconnect.cm.vpn.CameroonCarrier
import org.junit.Assert.assertEquals
import org.junit.Test

class CarrierOptimizerTest {
    @Test
    fun resolvesMtnAndOrangeCameroonMccMnc() {
        assertEquals(CameroonCarrier.MTN_CAMEROON, CameroonCarrier.fromMccMnc("62401"))
        assertEquals(CameroonCarrier.ORANGE_CAMEROON, CameroonCarrier.fromMccMnc("62402"))
        assertEquals(CameroonCarrier.OTHER, CameroonCarrier.fromMccMnc("20801"))
        assertEquals(CameroonCarrier.OTHER, CameroonCarrier.fromMccMnc(null))
    }
}
