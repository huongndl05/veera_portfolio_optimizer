const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/vnData');
module.exports = adapt(handler);
