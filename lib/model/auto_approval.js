'use strict';

// One production decision, isolated so its CFG and Sonar function complexity can
// be compared directly. All server business logic remains in coverage scope.
module.exports = function autoApproval(employee, leaveType) {
  return employee.is_auto_approve() || leaveType.is_auto_approve();
};
