const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/usData');
module.exports = adapt(handler);
