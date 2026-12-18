/*
 * Texts of the fault log (issue #61, VCU-REQ-027): one entry per code of src/app/fault_log.h.
 * 1xx warning, 2xx fault. title = list and overlay heading, text = what happened, action = what
 * to do. A code missing here is shown as "Code <n>".
 */
(function () {
  "use strict";
  const BMS_DTC = [
    ["BMS CAN send error", "The BMS could not send its CAN messages."],
    ["BMS CAN init error", "The BMS CAN controller did not start."],
    ["Battery pack fault", "The BMS reports a fault of the battery pack (module or sensor)."],
    ["Contactor fault", "The BMS reports a contactor fault."],
    ["Current sensor fault", "The BMS reports a fault of the shunt (current sensor)."],
    ["Pack voltage mismatch", "Measured pack voltage and sum of the cells do not match."],
    ["Pack voltage invalid", "The pack voltage is outside the valid range."],
    ["Cell limit exceeded", "A cell was above 4.25 V or a sensor above 65 \u00B0C for 1 s. The BMS stays in FAULT until it restarts."]
  ];
  const texts = {
    101: { title: "Cell overvoltage", text: "Highest cell above 4.15 V for 1 s. Charging is blocked (0 A).", action: "Stop charging. The warning clears when the cell voltage drops." },
    102: { title: "Cell undervoltage", text: "Lowest cell below 2.70 V for 1 s. Discharge is limited to 50 A.", action: "Drive gently and charge as soon as possible." },
    103: { title: "Cell overtemperature", text: "Hottest battery sensor above 60 \u00B0C for 1 s. Charging blocked, discharge limited to 50 A.", action: "Reduce load and let the battery cool down." },
    110: { title: "Inverter power limited", text: "The inverter limits the power (current or temperature limit).", action: "Drive gently. Check cooling if it happens often." },
    120: { title: "Inverter temperature high", text: "The inverter heatsink reached its critical temperature.", action: "Reduce load. Check coolant pump and fans." },
    121: { title: "Motor temperature high", text: "The motor reached its critical temperature.", action: "Reduce load. Check coolant pump and fans." },
    130: { title: "BMS messages lost", text: "The VCU no longer receives the BMS (CAN0).", action: "Check BMS power and CAN0 wiring." },
    131: { title: "Inverter messages lost", text: "The VCU no longer receives the inverter (CAN2).", action: "Check inverter power and CAN2 wiring." },
    132: { title: "Vehicle CAN lost", text: "The VCU no longer receives ABS/PSM (CAN1).", action: "Check ignition and CAN1 wiring." },
    133: { title: "Zombie-Slave messages lost", text: "The VCU no longer receives the Zombie-Slave (CAN0).", action: "Check Zombie-Slave power and CAN0 wiring." },
    210: { title: "BMS fault state", text: "The BMS is in FAULT state.", action: "Stop safely. The BMS clears the fault only after a restart." },
    211: { title: "Contactor manager fault", text: "The contactor sequence of the BMS ended in FAULT.", action: "Stop safely and check the contactors." },
    212: { title: "Contactor diagnostic code", text: "A contactor (manager, positive or precharge) reports a diagnostic code.", action: "Note the detail code and check the contactor." },
    220: { title: "Inverter error", text: "The inverter reports an error (lasterr).", action: "Note the detail code. Restart the inverter if it persists." },
    230: { title: "DC/DC fault", text: "The 12 V DC/DC converter reports a fault.", action: "Watch the 12 V voltage. Check the DC/DC converter." },
    231: { title: "Heater fault", text: "The Zombie-Slave reports a heater fault.", action: "Switch off the heater and check it." },
    240: { title: "Vehicle error state", text: "The Zombie-Slave is in ERROR state.", action: "Stop safely and restart the vehicle." },
    241: { title: "Forced shutdown", text: "The Zombie-Slave forces the vehicle to shut down.", action: "Stop safely." },
    250: { title: "CAN0 bus off", text: "The battery CAN bus (CAN0) went bus off.", action: "Check CAN0 wiring and termination." },
    251: { title: "CAN1 bus off", text: "The vehicle CAN bus (CAN1) went bus off.", action: "Check CAN1 wiring and termination." },
    252: { title: "CAN2 bus off", text: "The inverter CAN bus (CAN2) went bus off.", action: "Check CAN2 wiring and termination." },
    253: { title: "CAN3 bus off", text: "The spare CAN bus (CAN3) went bus off.", action: "Check CAN3 wiring." },
    260: { title: "Engine messages not sent", text: "The VCU cannot send the engine (DME) messages on the vehicle CAN. Instrument cluster and ABS will show faults.", action: "Check CAN1 wiring and that the ignition is on." }
  };
  BMS_DTC.forEach(function (d, bit) {
    texts[200 + bit] = { title: d[0], text: d[1], action: "Stop safely. Note the detail code." };
  });

  window.VcuFaultTexts = {
    get: function (code) {
      return texts[code] || { title: "Code " + code, text: "No description for this code.", action: "" };
    }
  };
})();
