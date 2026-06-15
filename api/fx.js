const { adapt } = require('./_wrap');
const { handler } = require('../netlify/functions/fx');
module.exports = adapt(handler);
