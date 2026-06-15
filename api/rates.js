const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/rates');
module.exports = adapt(handler);
