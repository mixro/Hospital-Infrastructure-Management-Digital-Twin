/** Plain-language help for each alarm code: what it means and what an operator looks at first. Teaching text, not a procedure. */
export interface AlarmHelp {
  means: string;
  check: string[];
}
const h = (means: string, ...check: string[]): AlarmHelp => ({ means, check });

export const ALARM_HELP: Record<string, AlarmHelp> = {
  // Electrical
  GRID_LOSS: h('The utility supply to the hospital has failed.', 'Confirm the generators have started and the ATS has transferred.', 'Check UPS runtime for critical care.', 'Look at the oil and fuel levels before a long run.'),
  GEN_FTS: h('A generator was told to start and did not.', 'Check the starting battery and the fuel supply.', 'Confirm the other set is carrying the essential load.', 'Reset the start failure only after the cause is known.'),
  GEN_FTRR: h('The engine runs but voltage or frequency is not steady enough to connect.', 'Compare voltage and frequency with their limits.', 'Check the governor and voltage regulator.'),
  GEN_UNAVAIL: h('A generator cannot be used, usually because it is isolated for work.', 'Check the maintenance record.', 'Work out whether one set can carry the essential load.'),
  GEN_HIGH_LOAD: h('A generator is close to its rating.', 'Confirm that load shedding has acted.', 'Find loads that can wait and switch them off.'),
  GEN_OL_TRIP: h('A generator tripped because it was overloaded.', 'Reduce the load before restarting.', 'Check why load shedding did not hold the load down.'),
  LOAD_SHED: h('Less important loads were switched off to protect the generators.', 'Tell the affected departments.', 'Check generator load before restoring anything.'),
  ATS_FTT: h('The transfer switch did not move to the other supply.', 'Confirm that both supplies are present.', 'Check the switch mechanism. Manual transfer is for trained staff only.'),
  BUS_DEAD: h('A distribution board has no voltage.', 'Trace upstream on the single-line diagram to the first point that is live.', 'Look for an open breaker there.'),
  FEEDER_TRIP: h('A breaker opened because of a fault or overload.', 'Do not reclose until the cause is found.', 'See which departments that feeder supplies.'),
  CRIT_LOSS: h('Critical care equipment has lost its supply.', 'Clinical staff must be told at once.', 'Check the UPS output and its board.'),
  TX_HIGH_LOAD: h('The transformer is carrying close to its rating.', 'Compare the load with its normal daily pattern.', 'Check the winding temperature if it is measured.'),
  TX_TRIP: h('A transformer disconnected itself to avoid damage.', 'Confirm the bus coupler closed and the other transformer carries the load.', 'Read its loading and temperature.', 'Never switch it back on before the cause is known.'),
  ONE_TX: h('One transformer supplies both halves of the switchboard, so there is no spare.', 'Find out why the other transformer is off.', 'Watch the loading of the one in service.'),
  UPS_ON_BATT: h('The UPS has lost its input and is using its battery.', 'Read the estimated runtime.', 'Find out why the input board is dead.'),
  UPS_LOW_BATT: h('The UPS battery is nearly empty.', 'Restore the input supply first.', 'Prepare for loss of the loads it feeds.'),
  UPS_BYPASS: h('The UPS is passing raw supply straight through, with no battery protection.', 'Check for overload or an internal fault.', 'Critical loads will drop if the supply fails now.'),
  UPS_OUTPUT_LOST: h('The UPS is no longer supplying its loads.', 'Clinical staff must be told at once.', 'Check battery state and input supply.'),
  // HVAC
  CHW_HIGH: h('Water leaving the plant is too warm to cool the building properly.', 'See whether both chillers are running.', 'Check chilled water flow and pumps.', 'Look at condenser water temperature.'),
  CW_HIGH: h('Water returning from the cooling towers is too hot. Chillers will trip if it keeps rising.', 'Check that the tower fans are running.', 'Check condenser water pumps and flow.'),
  CH_TRIP: h('A chiller stopped itself to avoid damage.', 'Read the trip reason beside the chiller.', 'Condenser temperature and water flow are the usual causes.'),
  CH_STOPPED: h('A chiller has no electrical supply.', 'Chillers are on normal power, so they stop when the grid fails.', 'Check the board that feeds them.'),
  PUMP_FAIL: h('The controller commanded a pump on but saw no running signal.', 'Check that the standby pump has taken over.', 'Look for a tripped overload or a switch left in Off.'),
  CT_FAN: h('A cooling tower fan has failed.', 'Watch the condenser water temperature.', 'The other tower should speed up.'),
  AHU_STOPPED: h('An air handling unit is not moving air.', 'Check its supply, its start command and its run status.', 'Theatres and intensive care lose room pressure quickly.'),
  ZONE_TEMP: h('A room is outside its temperature band.', 'Compare supply air temperature with its target.', 'Check the cooling valve position against its command.', 'Ask whether the sensor itself could be wrong.'),
  ZONE_DP: h('A clean area has lost the pressure that keeps dirty air out.', 'Compare supply and extract fan speeds.', 'Check for a blocked filter or an open door.'),
  FILTER_DP: h('The air filter is clogged.', 'Compare with the clean filter pressure drop.', 'Plan a filter change before air flow drops.'),
  VALVE_DEV: h('A valve is not where the controller told it to be.', 'Compare command with position feedback.', 'Suspect a stuck actuator or a loose linkage.'),
  MANUAL: h('An operator has taken this output away from the control program.', 'Ask who did it and why.', 'Return it to Auto when the work is finished.'),
  // Medical gas
  VIE_LOW: h('Liquid oxygen is low.', 'Arrange a delivery.', 'Confirm both reserve banks are full.'),
  O2_ON_RESERVE: h('Oxygen is coming from the reserve cylinders.', 'Find out why the main supply stopped.', 'Work out how many hours the reserve will last.'),
  O2_LOW: h('Oxygen pressure in this area is too low.', 'Clinical staff must be told at once.', 'Check whether one area or every area is low: one area suggests a leak or a closed valve.'),
  AIR_LOW: h('Medical air pressure is too low.', 'Check the compressors and the receiver pressure.', 'See whether every area is affected.'),
  VAC_LOW: h('Vacuum is too weak for suction equipment.', 'Check the vacuum pumps and reservoir.', 'Look for an outlet left open.'),
  O2_HIGH: h('Oxygen pressure is too high.', 'Check the line regulator.'),
  AIR_HIGH: h('Medical air pressure is too high.', 'Check the pressure reducing set.'),
  VAC_HIGH: h('Vacuum is stronger than intended.', 'Check the vacuum regulator.'),
  PLANT_STOPPED: h('A gas plant has stopped.', 'Check its electrical supply.', 'The receiver holds only a few minutes of supply.'),
  // Water
  TANK_LOW: h('Stored water is running down.', 'Compare inflow with outflow.', 'Check the mains supply and transfer pumps.'),
  MAINS_LOSS: h('No water is arriving from the utility.', 'Work out how long the stored water will last.', 'Ask departments to save water.'),
  TANK_HIGH: h('A tank is about to overflow.', 'Check for a transfer pump or inlet valve left in manual.', 'Compare the stop level with the setpoint.'),
  COLD_WARM: h('Cold water has warmed past 20 °C, where bacteria start to grow.', 'Check that water is moving through the tank.', 'Look for a tank that is larger than the hospital needs, or exposed to the sun.'),
  HWS_COOL: h('Hot water is stored below 60 °C, so bacteria such as legionella can survive.', 'Check the storage setpoint and the heater power.', 'Check the electrical supply of the heaters.', 'Tell the water safety group.'),
  HWS_HOT: h('Stored hot water is hot enough to scald people.', 'Check the setpoint and look for a heater in manual.'),
  HWS_RETURN: h('Water comes back from the floors too cool, so distant taps are not safe.', 'Check that a return pump is running.', 'Compare flow and return temperature. A large gap means poor circulation.'),
  HEATER_FAIL: h('A calorifier heater is commanded on but gives no heat.', 'Compare the heater command with its power reading.', 'Check fuses and the overheat cut-out.'),
  SUMP_HIGH: h('The basement sump is filling faster than it is emptied.', 'Check that a sewage pump is running.', 'Look for a blocked pump. Flooding of plant rooms is the danger.'),
  PUMPS_NO_POWER: h('Water pumps have no electrical supply.', 'Check the essential board.', 'Upper floors lose pressure first.'),
  LEAK: h('A zone is using far more water than its normal pattern.', 'Compare zone flow with others at the same hour.', 'Isolate the zone if a leak is found.'),
  LOW_PRESSURE: h('Water pressure in a zone is low.', 'Check the booster pump and the roof tank.', 'If only one zone is low, suspect a leak there.'),
  // Lifts
  LIFT_FAULT: h('A lift has stopped on a safety fault. Someone may be inside.', 'Call the lift on its intercom.', 'Only trained people may release passengers.'),
  LIFT_NO_POWER: h('A lift has no electrical supply.', 'Check whether it stopped between floors.', 'Keep the bed lifts, which are on essential power, for patients.'),
  LIFT_MAINT: h('A lift is out of service for planned work.', 'No action. Confirm when it is due back.'),
  // Fire
  SIM_FIRE_DRILL: h('A simulated fire alarm for teaching. In a real hospital the certified fire panel is in charge, never the BMS.', 'Watch the cause and effect table to see what each system does.'),
  DEVICE_FAULT: h('Fire detectors in this zone are not working.', 'The zone has less protection until they are repaired.', 'Arrange a fire watch if needed.'),
  ISOLATION: h('Detectors were switched off for work in the area.', 'Confirm a permit is open.', 'Restore them the same day.'),
  PANEL_ON_BATT: h('The fire panel has lost mains and runs on its battery.', 'Restore its supply before the battery runs out.'),
  FP_NO_POWER: h('The fire pump cannot start because it has no supply.', 'Treat as urgent: sprinklers rely on it.'),
  // Beds
  CAP_WARN: h('A ward is nearly full.', 'Check beds awaiting cleaning.'),
  CAP_CRIT: h('A ward has no spare beds.', 'Agree where the next patient goes.'),
  BED_RECON: h('Bed counts do not add up.', 'Review the last status changes.'),
};
